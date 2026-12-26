// Builds the stored verb forms of Spanish (ADR 0046, 0047) and puts them into the file storage of
// the app, where the background job of «Словарь» reads them. Node only, no new package.
//
//   node scripts/build-verbs.ts [--cache <dir>] [--persist-to <dir>] [--newer] [--sample]
//
// With S3 settings in the environment (production), the files go into that storage. Without them,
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
  type SourceEntry,
  VERB_GROUPS,
  type VerbGroup,
  verbBuiltKey,
  verbGroup,
  verbGroupKey,
  verbLicenceKey,
} from "../libs/formats/src/verbs.ts";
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

const CREDITS = [
  "Verb forms: Wiktionary contributors, <https://en.wiktionary.org/>, through kaikki.org. Licence CC BY-SA 4.0, <https://creativecommons.org/licenses/by-sa/4.0/>. We changed the data. No warranty.",
  "This app uses the Spanish dictionary of FreeLing, from the Spanish Resource Grammar (IULA, Universitat Pompeu Fabra). This resource and its use are covered by the Lesser General Public License For Linguistic Resources.",
];

const SAMPLE = "apps/api/src/scopes/textbook/frequentVerbs.es.json.gz";
const CORRECTIONS = "scripts/verb-corrections.es.json";

const { values: options } = parseArgs({
  options: {
    cache: { type: "string", default: join(homedir(), ".cache/airepetitor/verb-sources/es") },
    "persist-to": { type: "string", default: "apps/api/.wrangler/state" },
    newer: { type: "boolean", default: false },
    sample: { type: "boolean", default: false },
  },
});

/** The kept copy of a source; downloaded when there is none. */
async function source(url: string, date?: string): Promise<string> {
  const path = join(options.cache, url.slice(url.lastIndexOf("/") + 1));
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

async function readSources() {
  await mkdir(options.cache, { recursive: true });
  const wiktionary = new Map<string, SourceEntry[]>();
  const lines = createInterface({
    input: createReadStream(await source(KAIKKI_URL, KAIKKI_DATE)).pipe(createGunzip()),
    crlfDelay: Infinity,
  });
  for await (const line of lines)
    if (line.includes('"conjugation"')) addTables(wiktionary, JSON.parse(line) as WiktionaryLine);
  const freeling = new Map<string, FreelingVerb>();
  for (const file of FREELING_FILES)
    addFreelingLines(freeling, await readFile(await source(`${FREELING_URL}/${file}`), "utf8"));
  const licence = await readFile(await source(`${FREELING_URL}/${FREELING_LICENCE}`), "utf8");
  return { wiktionary, freeling, licence };
}

/** Writes the data of the coverage test again, with the same list and the sets of forms of now. */
async function writeSample(verbs: ReadonlyMap<string, SourceEntry[]>) {
  const old = JSON.parse(gunzipSync(await readFile(SAMPLE)).toString()) as {
    list: string;
    verbs: VerbGroup;
  };
  const listed = Object.keys(old.verbs);
  const absent = listed.filter((verb) => !verbs.has(verb));
  if (absent.length) console.warn(`Not in the sources: ${absent.join(", ")}`);
  const sample: VerbGroup = Object.fromEntries(listed.map((verb) => [verb, verbs.get(verb) ?? []]));
  const data = { list: old.list, credits: CREDITS, verbs: sample };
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

const { wiktionary, freeling, licence } = await readSources();
const corrections = JSON.parse(await readFile(CORRECTIONS, "utf8")) as Correction[];
const { verbs, report } = mergeSources(wiktionary, freeling, corrections);

const differences = join(options.cache, "differences.tsv");
await writeFile(differences, `verb\trow\tcell\tWiktionary\tFreeLing\n${report.join("\n")}\n`);
console.log(`${report.length} differences between the sources: ${differences}`);
if (options.sample) await writeSample(verbs);

const groups = Array.from({ length: VERB_GROUPS }, (): VerbGroup => ({}));
for (const [verb, entries] of verbs) groups[verbGroup(verb)]![verb] = entries;

const { store, close } = await openStore();
const text = (value: string) => new TextEncoder().encode(value);
await store.write(
  verbLicenceKey("es"),
  text(`${CREDITS.join("\n\n")}\n\n${licence}`),
  "text/plain; charset=utf-8",
);
for (const [group, content] of groups.entries())
  await store.write(
    verbGroupKey("es", group),
    text(JSON.stringify(content)),
    "application/json; charset=utf-8",
  );
// Last: the app builds the tables again from the files that are all there.
await store.write(verbBuiltKey("es"), text(String(Date.now())), "text/plain; charset=utf-8");
await close();
console.log(`Stored ${verbs.size} verbs in ${VERB_GROUPS} files.`);
