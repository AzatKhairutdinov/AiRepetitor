// Builds the stored verb forms of Spanish, English, French, German, Italian, Portuguese, Turkish,
// Japanese and Korean (ADR 0046, 0047, 0051, 0052) and puts them into the file storage of the app,
// where the background job of «Словарь» reads them. Node only, no new package.
//
//   node scripts/build-verbs.ts [--language es|en|fr|de|it|pt|tr|ja|ko] [--cache <dir>]
//     [--persist-to <dir>] [--newer] [--sample]
//
// Without `--language`, it builds all of them. With S3 settings in the environment (production), the files go into that storage. Without them,
// they go into the local R2 storage of wrangler: of dev, or of the folder of `--persist-to`.
// The downloaded sources stay in the cache folder: kaikki.org replaces its file, so a later run
// needs the kept copy. `--newer` takes a file of kaikki.org of another date.
// `--sample` also writes the sets of forms of the coverage test again, for the verbs it lists.
import { createReadStream, createWriteStream, existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream } from "node:stream/web";
import { parseArgs } from "node:util";
import { createGunzip, gunzipSync, gzipSync } from "node:zlib";
import type { Env } from "../apps/api/src/shared/env.ts";
import { type ObjectStore, objectStoreFor } from "../apps/api/src/shared/storage.ts";
import {
  type EnglishGroup,
  type RowsEntry,
  type SourceEntry,
  VERB_CREDITS,
  VERB_GROUPS,
  type VerbGroup,
  verbBuiltKey,
  verbGroup,
  verbGroupKey,
  verbLicenceKey,
} from "../libs/formats/src/verbs.ts";
import {
  type EnglishCorrection,
  type EnglishLine,
  type WiktionaryVerb,
  addEnglishLine,
  agidVerbs,
  mergeEnglish,
} from "./english-verb-sources.ts";
import {
  type Correction,
  type FreelingVerb,
  type WiktionaryLine,
  addFreelingLines,
  addTables,
  mergeSources,
} from "./verb-sources.ts";
import {
  type PersonLanguage,
  type RowsCorrection,
  type SecondVerb,
  addEaglesLines,
  addJmdictEntry,
  addKoreanLine,
  addMorphoLines,
  addMorphyLines,
  addPersonLine,
  addReflexive,
  addUnimorphLines,
  markNouns,
  mergeRows,
} from "./verb-sources-more.ts";

const KAIKKI = {
  es: {
    url: "https://kaikki.org/dictionary/Spanish/kaikki.org-dictionary-Spanish.jsonl.gz",
    /** The `Last-Modified` of the file that the decision record names. */
    date: "Fri, 30 Oct 2026 23:17:42 GMT",
  },
  en: {
    url: "https://kaikki.org/dictionary/English/kaikki.org-dictionary-English.jsonl.gz",
    date: "Fri, 30 Oct 2026 23:09:26 GMT",
  },
  fr: {
    url: "https://kaikki.org/dictionary/French/kaikki.org-dictionary-French.jsonl.gz",
    date: "Fri, 30 Oct 2026 23:28:52 GMT",
  },
  de: {
    url: "https://kaikki.org/dictionary/German/kaikki.org-dictionary-German.jsonl.gz",
    date: "Fri, 30 Oct 2026 23:14:06 GMT",
  },
  it: {
    url: "https://kaikki.org/dictionary/Italian/kaikki.org-dictionary-Italian.jsonl.gz",
    date: "Fri, 30 Oct 2026 22:55:12 GMT",
  },
  pt: {
    url: "https://kaikki.org/dictionary/Portuguese/kaikki.org-dictionary-Portuguese.jsonl.gz",
    date: "Fri, 30 Oct 2026 23:12:00 GMT",
  },
  tr: {
    url: "https://kaikki.org/dictionary/Turkish/kaikki.org-dictionary-Turkish.jsonl.gz",
    date: "Fri, 30 Oct 2026 23:01:45 GMT",
  },
  ko: {
    url: "https://kaikki.org/dictionary/Korean/kaikki.org-dictionary-Korean.jsonl.gz",
    date: "Fri, 30 Oct 2026 23:11:48 GMT",
  },
};
const FREELING_URL = "https://raw.githubusercontent.com/TALP-UPC/FreeLing/0bae6b7f6d";
const FREELING_FILES = ["data/es/dictionary/entries/MM.verb", "data/es/dictionary/entries/MM.vaux"];
const FREELING_LICENCE = "LICENSES/LGPLLR.license";
/** AGID 2016.01.19, of the release of its word lists. */
const AGID_URL = "https://raw.githubusercontent.com/en-wl/wordlist/rel-2016.01.19/agid";
/** The part of the README of AGID that holds the notices of its sources. */
const AGID_NOTICES = "COPYRIGHT AND SOURCE:";
const MORPHOBR_URL = "https://raw.githubusercontent.com/LR-POR/MorphoBr/ccd83dbaf6";
/** MorphoBr has one file of verbs for each first letter that a Portuguese verb has. */
const MORPHOBR_LETTERS = [..."abcdefghijlmnopqrstvz"];
const UNIMORPH_URL = "https://raw.githubusercontent.com/unimorph/tur/6c179ace7d";
/** EDRDG replaces the file and asks for a new copy each month, so it has no fixed date. */
const JMDICT_URL = "http://ftp.edrdg.org/pub/Nihongo/JMdict_e.gz";

const sample = (language: string) =>
  `apps/api/src/scopes/textbook/frequentVerbs.${language}.json.gz`;
const corrections = async <T>(language: string) =>
  JSON.parse(await readFile(`scripts/verb-corrections.${language}.json`, "utf8")) as T[];

const { values: options } = parseArgs({
  options: {
    language: { type: "string" },
    cache: { type: "string" },
    "persist-to": { type: "string", default: "apps/api/.wrangler/state" },
    newer: { type: "boolean", default: false },
    sample: { type: "boolean", default: false },
  },
});

/** The kept copy of a source; downloaded when there is none. */
async function source(cache: string, url: string, date?: string): Promise<string> {
  const path = join(cache, url.slice(url.lastIndexOf("/") + 1));
  if (existsSync(path)) return path;
  console.log(`Downloading ${url}`);
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`${url}: HTTP ${response.status}`);
  const modified = response.headers.get("last-modified");
  if (date && modified !== date && !options.newer)
    throw new Error(
      `${url} is of ${modified}, and the decision record names ${date}. ` +
        "Put the kept copy into the cache folder, or run again with --newer.",
    );
  // The types of the web stream of `fetch` and of Node differ; the object is the same.
  const body = Readable.fromWeb(response.body as ReadableStream);
  await pipeline(body, createWriteStream(`${path}.part`));
  await rename(`${path}.part`, path);
  return path;
}

/** Each line of the kaikki.org extract that holds `mark`. */
async function* kaikkiLines(cache: string, language: keyof typeof KAIKKI, mark: string) {
  const { url, date } = KAIKKI[language];
  const lines = createInterface({
    input: createReadStream(await source(cache, url, date)).pipe(createGunzip()),
    crlfDelay: Infinity,
  });
  for await (const line of lines) if (line.includes(mark)) yield JSON.parse(line) as unknown;
}

/** What one language stores: the sets of forms of each verb and what goes with them. */
interface Built {
  verbs: ReadonlyMap<string, unknown[]>;
  /** The credits of the sources, in the sample of the coverage test. */
  credits: string[];
  /** The credits and licences of the data. */
  licences: string;
  /** The forms that the two sources disagree about, one a line. */
  report: string[];
  columns: string;
}

async function spanish(cache: string): Promise<Built> {
  const wiktionary = new Map<string, SourceEntry[]>();
  for await (const line of kaikkiLines(cache, "es", '"conjugation"'))
    addTables(wiktionary, line as WiktionaryLine);
  const freeling = new Map<string, FreelingVerb>();
  for (const file of FREELING_FILES)
    addFreelingLines(
      freeling,
      await readFile(await source(cache, `${FREELING_URL}/${file}`), "utf8"),
    );
  const licence = await readFile(
    await source(cache, `${FREELING_URL}/${FREELING_LICENCE}`),
    "utf8",
  );
  const { verbs, report } = mergeSources(wiktionary, freeling, await corrections<Correction>("es"));
  const credits = [VERB_CREDITS.wiktionary, VERB_CREDITS.freeling];
  return {
    verbs,
    credits,
    licences: `${credits.join("\n\n")}\n\n${licence}`,
    report,
    columns: "verb\trow\tcell\tWiktionary\tFreeLing",
  };
}

async function english(cache: string): Promise<Built> {
  const wiktionary = new Map<string, WiktionaryVerb[]>();
  for await (const line of kaikkiLines(cache, "en", '"pos": "verb"'))
    addEnglishLine(wiktionary, line as EnglishLine);
  const agid = agidVerbs(await readFile(await source(cache, `${AGID_URL}/infl.txt`), "utf8"));
  const readme = await readFile(await source(cache, `${AGID_URL}/README`), "utf8");
  const notices = readme.indexOf(AGID_NOTICES);
  if (notices < 0) throw new Error(`The README of AGID has no part «${AGID_NOTICES}»`);
  const { verbs, report } = mergeEnglish(
    wiktionary,
    agid,
    await corrections<EnglishCorrection>("en"),
  );
  const credits = [VERB_CREDITS.wiktionary];
  return {
    verbs,
    credits,
    licences: `${credits.join("\n\n")}\n\n${readme.slice(notices)}`,
    report,
    columns: "verb\tform\tWiktionary\tAGID",
  };
}

/** The second source of a language with tables by person, and the licence text of its data. */
const SECOND: Record<
  PersonLanguage,
  {
    name: keyof typeof VERB_CREDITS | "morphobr";
    urls: string[];
    add: (all: Map<string, SecondVerb>, text: string) => void;
    licence: string;
  }
> = {
  fr: {
    name: "lefff",
    urls: ["MM.verb", "MM.vaux"].map((f) => `${FREELING_URL}/data/fr/dictionary/entries/${f}`),
    add: (all, text) => addEaglesLines("fr", all, text),
    licence: `${FREELING_URL}/${FREELING_LICENCE}`,
  },
  de: {
    name: "morphy",
    urls: [`${FREELING_URL}/data/de/dictionary/entries/verbs`],
    add: addMorphyLines,
    licence: "",
  },
  it: {
    name: "morphit",
    urls: [`${FREELING_URL}/data/it/dictionary/entries/verbs`],
    add: (all, text) => addEaglesLines("it", all, text),
    licence: "",
  },
  pt: {
    name: "morphobr",
    urls: MORPHOBR_LETTERS.map((letter) => `${MORPHOBR_URL}/verbs/verbs-${letter}.dict`),
    add: addMorphoLines,
    // Apache 2.0 asks for a copy of the licence with the data, not for a line on the screen.
    licence: `${MORPHOBR_URL}/LICENSE`,
  },
  tr: { name: "unimorph", urls: [`${UNIMORPH_URL}/tur`], add: addUnimorphLines, licence: "" },
};

async function byPerson(language: PersonLanguage, cache: string): Promise<Built> {
  const wiktionary = new Map<string, RowsEntry[]>();
  const reflexive = new Map<string, RowsEntry[]>();
  for await (const line of kaikkiLines(cache, language, '"conjugation"'))
    addPersonLine(language, wiktionary, line as WiktionaryLine, reflexive);
  addReflexive(wiktionary, reflexive);
  const { name, urls, add, licence } = SECOND[language];
  // FreeLing names the files of each language alike, so each language keeps them apart.
  const own = join(cache, language);
  await mkdir(own, { recursive: true });
  const second = new Map<string, SecondVerb>();
  for (const url of urls) add(second, await readFile(await source(own, url), "utf8"));
  const text = licence ? await readFile(await source(own, licence), "utf8") : "";
  const corrected = existsSync(`scripts/verb-corrections.${language}.json`)
    ? await corrections<RowsCorrection>(language)
    : [];
  const { verbs, report } = mergeRows(language, name, wiktionary, second, corrected);
  const credit = name === "morphobr" ? [] : [VERB_CREDITS[name]];
  const credits = [VERB_CREDITS.wiktionary, ...credit];
  return {
    verbs,
    credits,
    licences: [...credits, text].join("\n\n"),
    report,
    columns: `verb\trow\tcell\tWiktionary\t${name}`,
  };
}

async function japanese(cache: string): Promise<Built> {
  const verbs = new Map<string, RowsEntry[]>();
  const lines = createInterface({
    input: createReadStream(await source(cache, JMDICT_URL)).pipe(createGunzip()),
    crlfDelay: Infinity,
  });
  let entry: string[] = [];
  for await (const line of lines) {
    if (line === "<entry>") entry = [];
    entry.push(line);
    if (line === "</entry>") addJmdictEntry(verbs, entry.join("\n"));
  }
  const credits = [VERB_CREDITS.jmdict];
  return { verbs, credits, licences: credits.join("\n\n"), report: [], columns: "verb" };
}

async function korean(cache: string): Promise<Built> {
  const verbs = new Map<string, RowsEntry[]>();
  const nouns = new Set<string>();
  for await (const line of kaikkiLines(cache, "ko", '"pos": ')) {
    const read = line as WiktionaryLine;
    if (read.pos === "noun") nouns.add(read.word.normalize("NFC"));
    else addKoreanLine(verbs, read);
  }
  markNouns(verbs, nouns);
  const credits = [VERB_CREDITS.wiktionary];
  return { verbs, credits, licences: credits.join("\n\n"), report: [], columns: "verb" };
}

const BUILDERS = {
  es: spanish,
  en: english,
  fr: (cache: string) => byPerson("fr", cache),
  de: (cache: string) => byPerson("de", cache),
  it: (cache: string) => byPerson("it", cache),
  pt: (cache: string) => byPerson("pt", cache),
  tr: (cache: string) => byPerson("tr", cache),
  ja: japanese,
  ko: korean,
};
type Language = keyof typeof BUILDERS;

/** Writes the data of the coverage test again, with the same list and the sets of forms of now. */
async function writeSample(language: string, { verbs, credits }: Built) {
  const old = JSON.parse(gunzipSync(await readFile(sample(language))).toString()) as {
    list: string;
    verbs: VerbGroup | EnglishGroup;
  };
  const listed = Object.keys(old.verbs);
  const absent = listed.filter((verb) => !verbs.has(verb));
  if (absent.length) console.warn(`Not in the sources: ${absent.join(", ")}`);
  const sets = Object.fromEntries(listed.map((verb) => [verb, verbs.get(verb) ?? []]));
  const data = { list: old.list, credits, verbs: sets };
  await writeFile(sample(language), gzipSync(JSON.stringify(data)));
  console.log(`Wrote ${sample(language)}`);
}

/** The file storage of the app, and how to close it. */
async function openStore(): Promise<{ store: ObjectStore; close: () => Promise<void> }> {
  if (process.env.S3_ENDPOINT)
    return { store: objectStoreFor(process.env as unknown as Env), close: async () => {} };
  const { getPlatformProxy } = await import("wrangler");
  const proxy = await getPlatformProxy<Env>({
    configPath: "apps/api/wrangler.toml",
    persist: { path: join(options["persist-to"], "v3") },
  });
  return { store: objectStoreFor({ FILES: proxy.env.FILES } as Env), close: () => proxy.dispose() };
}

async function build(language: Language, store: ObjectStore) {
  const cache = options.cache ?? join(homedir(), ".cache/airepetitor/verb-sources", language);
  await mkdir(cache, { recursive: true });
  const built: Built = await BUILDERS[language](cache);

  const differences = join(cache, `differences.${language}.tsv`);
  await writeFile(differences, `${built.columns}\n${built.report.join("\n")}\n`);
  console.log(`${built.report.length} differences between the sources: ${differences}`);
  if (options.sample) await writeSample(language, built);

  const groups = Array.from({ length: VERB_GROUPS }, (): Record<string, unknown[]> => ({}));
  for (const [verb, entries] of built.verbs) groups[verbGroup(verb)]![verb] = entries;

  const text = (value: string) => new TextEncoder().encode(value);
  await store.write(verbLicenceKey(language), text(built.licences), "text/plain; charset=utf-8");
  for (const [group, content] of groups.entries())
    await store.write(
      verbGroupKey(language, group),
      text(JSON.stringify(content)),
      "application/json; charset=utf-8",
    );
  // Last: the app builds the tables again from the files that are all there.
  await store.write(verbBuiltKey(language), text(String(Date.now())), "text/plain; charset=utf-8");
  console.log(`Stored ${built.verbs.size} verbs of «${language}» in ${VERB_GROUPS} files.`);
}

const languages = (Object.keys(BUILDERS) as Language[]).filter(
  (language) => !options.language || options.language === language,
);
if (!languages.length) throw new Error(`No sources for the language ${options.language}`);
const { store, close } = await openStore();
for (const language of languages) await build(language, store);
await close();
