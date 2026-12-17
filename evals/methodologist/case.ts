// A reference case of the Methodologist («Методист»): the inputs it reads and the errors that are
// known to be in them. One JSON file per case in `cases/`. Types of the Digest and of the Textbook
// edit come from the contract; the Textbook data is a plain copy of the rows `buildView` reads.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type {
  Digest,
  DigestExample,
  DigestTable,
  TextbookEdit,
  TextbookSectionKey,
} from "../../libs/contract/src/server/api.schemas.ts";

const here = import.meta.dirname;

/** What was planted on purpose. A found error that nobody planted has no `injection`. */
type Injection =
  | "invented-example"
  | "missed-rule"
  | "merged-angles"
  | "duplicate"
  | "long-sentence"
  | "wrong-form"
  | "template-break"
  | "contradiction"
  | "invented-rule"
  | "bureaucratic-word";

interface ExpectedError {
  /** One of the kinds the prompt of the matching Methodologist names. */
  kind: string;
  /** Text of the input that locates the error: of the Source texts for «пропуск», else of the work. */
  quote: string;
  /** True when the error was planted on purpose; then `injection` says how. */
  injected: boolean;
  injection?: Injection;
}

interface SourceText {
  fileName: string;
  text: string;
}

interface CaseBase {
  /** The file name without `.json`. */
  id: string;
  /** What the case is about, for the people who read the set. */
  summary: string;
  /** The name the prompt gets: «Испанский». */
  language: string;
  /** Code Checks violations that are left when the Methodologist reads the work. */
  violations: string[];
  /** True when the work has no error: the case counts false alarms. */
  clean: boolean;
  expected: ExpectedError[];
}

interface DigestCase extends CaseBase {
  type: "digest";
  digest: Digest;
  sources: SourceText[];
}

/** The rows of one Entry as `buildView` reads them, with its Angles, Sources and links. */
export interface TextbookEntryData {
  title: string;
  rule: string[];
  table?: DigestTable;
  examples: DigestExample[];
  angles: { materialId: string; heading: string; text: string }[];
  /** Materials the Entry came from. */
  sources: string[];
  /** Titles of the Entries it links to with «см. также». */
  seeAlso: string[];
}

export interface TextbookTopicData {
  section: TextbookSectionKey;
  title: string;
  entries: TextbookEntryData[];
}

interface EditCase extends CaseBase {
  type: "textbookEdit";
  /** The id the edit's own Angles carry; it marks «Ракурс этого материала». */
  materialId: string;
  digest: Digest;
  /** The Digest whose edit is in the Textbook now, when the Material is processed again. */
  previousDigest: Digest | null;
  /** The Textbook before the edit, topics in the order of the Textbook. */
  textbook: TextbookTopicData[];
  edit: TextbookEdit;
}

export type MethodologistCase = DigestCase | EditCase;

/** Section keys in the order of the Textbook, as `buildView` sorts the Topics. */
export const SECTION_ORDER: readonly TextbookSectionKey[] = [
  "sounds",
  "grammar",
  "functions",
  "vocabulary",
];

/** Short ids the edit uses: T1… for Topics, E1… for Entries, in the order of `buildView`. */
export function textbookKeys(textbook: TextbookTopicData[]) {
  const sorted = [...textbook].sort(
    (a, b) => SECTION_ORDER.indexOf(a.section) - SECTION_ORDER.indexOf(b.section),
  );
  const topics = new Map<string, TextbookTopicData>();
  const entries = new Map<string, TextbookEntryData>();
  let entryNo = 0;
  for (const [i, topic] of sorted.entries()) {
    topics.set(`T${i + 1}`, topic);
    for (const entry of topic.entries) entries.set(`E${++entryNo}`, entry);
  }
  return { topics, entries };
}

const casesDir = path.join(here, "cases");

/** Every case of the set, in the order of their file names. Well-formedness is the test's job. */
export function loadCases(dir: string = casesDir): MethodologistCase[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => ({
      ...(JSON.parse(readFileSync(path.join(dir, f), "utf8")) as Omit<MethodologistCase, "id">),
      id: f.slice(0, -".json".length),
    })) as MethodologistCase[];
}

function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === "object") return Object.values(value).flatMap(strings);
  return [];
}

/** Every text of the work under review: the Digest, or the Textbook edit. */
export function workTexts(c: MethodologistCase): string[] {
  return strings(c.type === "digest" ? c.digest : c.edit);
}

/** Every text of the inputs that are not the work: Source texts, the Digest of an edit, the Textbook. */
export function contextTexts(c: MethodologistCase): string[] {
  return c.type === "digest"
    ? strings(c.sources)
    : strings([c.digest, c.previousDigest, c.textbook]);
}

/** One version of a Digest in a chain, with the errors that are known to be in it. */
interface ChainVersion {
  /** «draft», «after round 1»: where in the chain the version stands. */
  label: string;
  digest: Digest;
  expected: ExpectedError[];
}

/**
 * A small chain of hand-made versions of one Digest: the draft, the version after round 1 and the
 * version after round 2. It tests the stop rules over stored reports, with no call to the Tutor.
 * One JSON file per chain in `cases/chains/`.
 */
export interface ChainCase {
  /** The file name without `.json`. */
  id: string;
  summary: string;
  language: string;
  violations: string[];
  sources: SourceText[];
  /** The draft first, then one version for each round. */
  versions: ChainVersion[];
}

const chainsDir = path.join(casesDir, "chains");

/** Every chain, in the order of their file names. Well-formedness is the test's job. */
export function loadChains(dir: string = chainsDir): ChainCase[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => ({
      ...(JSON.parse(readFileSync(path.join(dir, f), "utf8")) as Omit<ChainCase, "id">),
      id: f.slice(0, -".json".length),
    }));
}

/** One version of a chain as a Digest case, so that the Methodologist reviews it like any other. */
export function chainVersionCase(chain: ChainCase, round: number): MethodologistCase {
  const version = chain.versions[round];
  if (!version) throw new Error(`${chain.id}: no version for round ${round}`);
  return {
    id: `${chain.id}#${round}`,
    summary: `${chain.summary} (${version.label})`,
    type: "digest",
    language: chain.language,
    violations: chain.violations,
    clean: version.expected.length === 0,
    expected: version.expected,
    digest: version.digest,
    sources: chain.sources,
  };
}
