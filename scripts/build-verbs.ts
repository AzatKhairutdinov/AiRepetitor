// Builds the stored verb forms of Spanish (ADR 0046, 0047) or Serbian (ADR 0046, 0051) and puts
// them into the file storage of the app, where the background job of «Словарь» reads them. Node
// only, no new package.
//
//   node scripts/build-verbs.ts [--language es|sr] [--cache <dir>] [--persist-to <dir>] [--newer]
//     [--sample]
//
// With S3 settings in the environment (production), the files go into that storage. Without them,
// they go into the local R2 storage of wrangler: of dev, or of the folder of `--persist-to`.
// The downloaded sources stay in the cache folder: kaikki.org replaces its file, so a later run
// needs the kept copy. `--newer` takes a file of kaikki.org of another date.
// `--sample` also writes the sets of forms of the coverage test again: of the Spanish verbs that it
// lists, or of the 500 most frequent verbs of the Serbian treebank.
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
  type SourceEntry,
  VERB_CREDITS,
  VERB_GROUPS,
  type VerbGroup,
  verbBuiltKey,
  verbGroup,
  verbGroupKey,
  verbLicenceKey,
  withoutSerbianSe,
} from "../libs/formats/src/verbs.ts";
import {
  type SerbianCorrection,
  type SerbianLine,
  type SerbianWord,
  type SrlexVerb,
  addSerbianEntry,
  addSrlexLine,
  frequentVerbs,
  mergeSerbian,
} from "./serbian-sources.ts";
import {
  type Correction,
  type FreelingVerb,
  type WiktionaryLine,
  addFreelingLines,
  addTables,
  mergeSources,
} from "./verb-sources.ts";

const KAIKKI_URL = "https://kaikki.org/dictionary/Spanish/kaikki.org-dictionary-Spanish.jsonl.gz";
/** The `Last-Modified` of the file that the decision record names. */
const KAIKKI_DATE = "Fri, 30 Oct 2026 23:17:42 GMT";
const FREELING_URL = "https://raw.githubusercontent.com/TALP-UPC/FreeLing/0bae6b7f6d";
const FREELING_FILES = ["data/es/dictionary/entries/MM.verb", "data/es/dictionary/entries/MM.vaux"];
const FREELING_LICENCE = "LICENSES/LGPLLR.license";

const SERBIAN_KAIKKI_URL =
  "https://kaikki.org/dictionary/Serbo-Croatian/kaikki.org-dictionary-SerboCroatian.jsonl.gz";
const SERBIAN_KAIKKI_DATE = "Fri, 30 Oct 2026 23:15:57 GMT";
const SRLEX_URL =
  "https://www.clarin.si/repository/xmlui/bitstream/handle/11356/1233/srLex_v1.3.gz";
const UD_URL = "https://raw.githubusercontent.com/UniversalDependencies/UD_Serbian-SET/81798c1cf1";
const UD_FILES = ["train", "dev", "test"].map((part) => `sr_set-ud-${part}.conllu`);
const UD_CREDIT =
  "The 500 verbs with the most words marked VERB in the treebank UD_Serbian-SET at 81798c1cf1, " +
  "by Universal Dependencies contributors, " +
  "https://github.com/UniversalDependencies/UD_Serbian-SET. Licence CC BY-SA 4.0, " +
  "https://creativecommons.org/licenses/by-sa/4.0/. We changed the data.";

const { values: options } = parseArgs({
  options: {
    language: { type: "string", default: "es" },
    cache: { type: "string" },
    "persist-to": { type: "string", default: "apps/api/.wrangler/state" },
    newer: { type: "boolean", default: false },
    sample: { type: "boolean", default: false },
  },
});
const language = options.language;
if (language !== "es" && language !== "sr")
  throw new Error(`No sources for the language "${language}".`);
const cache = options.cache ?? join(homedir(), ".cache/airepetitor/verb-sources", language);
const SAMPLE = `apps/api/src/scopes/textbook/frequentVerbs.${language}.json.gz`;
const CORRECTIONS = `scripts/verb-corrections.${language}.json`;

/** The kept copy of a source; downloaded when there is none. */
async function source(url: string, date?: string): Promise<string> {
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

/** The lines of a kept `.gz` file, one by one. */
const gzipLines = (path: string) =>
  createInterface({ input: createReadStream(path).pipe(createGunzip()), crlfDelay: Infinity });

async function readSources() {
  const wiktionary = new Map<string, SourceEntry[]>();
  for await (const line of gzipLines(await source(KAIKKI_URL, KAIKKI_DATE)))
    if (line.includes('"conjugation"')) addTables(wiktionary, JSON.parse(line) as WiktionaryLine);
  const freeling = new Map<string, FreelingVerb>();
  for (const file of FREELING_FILES)
    addFreelingLines(freeling, await readFile(await source(`${FREELING_URL}/${file}`), "utf8"));
  const licence = await readFile(await source(`${FREELING_URL}/${FREELING_LICENCE}`), "utf8");
  return { wiktionary, freeling, licence };
}

/** Writes the data of the coverage test again, with the same list and the sets of forms of now. */
async function writeSpanishSample(verbs: ReadonlyMap<string, SourceEntry[]>) {
  const old = JSON.parse(gunzipSync(await readFile(SAMPLE)).toString()) as {
    list: string;
    verbs: VerbGroup;
  };
  const listed = Object.keys(old.verbs);
  const absent = listed.filter((verb) => !verbs.has(verb));
  if (absent.length) console.warn(`Not in the sources: ${absent.join(", ")}`);
  const sample: VerbGroup = Object.fromEntries(listed.map((verb) => [verb, verbs.get(verb) ?? []]));
  await writeSample({ list: old.list, credits: SPANISH_CREDITS, verbs: sample });
}

async function writeSample(data: { list: string; credits: string[]; verbs: object }) {
  await writeFile(SAMPLE, gzipSync(JSON.stringify(data)));
  console.log(`Wrote ${SAMPLE}`);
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

const SPANISH_CREDITS = [VERB_CREDITS.wiktionary, VERB_CREDITS.freeling];
const SERBIAN_CREDITS = [VERB_CREDITS.srlex, VERB_CREDITS.wiktionary];

/** What the files of one language are built from. */
interface Built {
  verbs: ReadonlyMap<string, unknown>;
  /** The number of the file that holds a verb. */
  groupOf: (verb: string) => number;
  licence: string;
  /** The first line of the report of the differences between the two sources, and the rest. */
  report: [string, ...string[]];
}

const readCorrections = async <T>() => JSON.parse(await readFile(CORRECTIONS, "utf8")) as T[];

async function buildSpanish(): Promise<Built> {
  const { wiktionary, freeling, licence } = await readSources();
  const { verbs, report } = mergeSources(wiktionary, freeling, await readCorrections<Correction>());
  if (options.sample) await writeSpanishSample(verbs);
  return {
    verbs,
    groupOf: verbGroup,
    licence: `${SPANISH_CREDITS.join("\n\n")}\n\n${licence}`,
    report: ["verb\trow\tcell\tWiktionary\tFreeLing", ...report],
  };
}

async function buildSerbian(): Promise<Built> {
  const words = new Map<string, SerbianWord[]>();
  for await (const line of gzipLines(await source(SERBIAN_KAIKKI_URL, SERBIAN_KAIKKI_DATE)))
    if (line.includes('"verb"')) addSerbianEntry(words, JSON.parse(line) as SerbianLine);
  const srlex = new Map<string, SrlexVerb>();
  for await (const line of gzipLines(await source(SRLEX_URL))) addSrlexLine(srlex, line);
  const corrections = await readCorrections<SerbianCorrection>();
  const { verbs, report } = mergeSerbian(srlex, words, corrections);
  if (options.sample) {
    const files: string[] = [];
    for (const file of UD_FILES)
      files.push(await readFile(await source(`${UD_URL}/${file}`), "utf8"));
    const sample = Object.fromEntries(
      frequentVerbs(files, 500).map((verb) => [verb, verbs.get(verb) ?? []]),
    );
    await writeSample({ list: UD_CREDIT, credits: SERBIAN_CREDITS, verbs: sample });
  }
  return {
    verbs,
    groupOf: (verb) => verbGroup(withoutSerbianSe(verb)),
    licence: `${SERBIAN_CREDITS.join("\n\n")}\n`,
    report: ["verb\trow\tcell\tsrLex\tWiktionary", ...report],
  };
}

await mkdir(cache, { recursive: true });
const { verbs, groupOf, licence, report } = await (language === "es"
  ? buildSpanish()
  : buildSerbian());

const differences = join(cache, "differences.tsv");
await writeFile(differences, `${report.join("\n")}\n`);
console.log(`${report.length - 1} differences between the sources: ${differences}`);

const groups = Array.from({ length: VERB_GROUPS }, (): Record<string, unknown> => ({}));
for (const [verb, entries] of verbs) groups[groupOf(verb)]![verb] = entries;

const { store, close } = await openStore();
const text = (value: string) => new TextEncoder().encode(value);
await store.write(verbLicenceKey(language), text(licence), "text/plain; charset=utf-8");
for (const [group, content] of groups.entries())
  await store.write(
    verbGroupKey(language, group),
    text(JSON.stringify(content)),
    "application/json; charset=utf-8",
  );
// Last: the app builds the tables again from the files that are all there.
await store.write(verbBuiltKey(language), text(String(Date.now())), "text/plain; charset=utf-8");
await close();
console.log(`Stored ${verbs.size} verbs in ${VERB_GROUPS} files.`);
