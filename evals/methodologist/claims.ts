// The claims of a case and the text they must come from, found by code with no call to a model. A
// claim is one thing the work says that a source can confirm: a sentence of a rule, a table row, a word
// with its translation, the right form of a mistake with its note, or the text of an Angle. A field
// decides what a claim is, never a guess: code cannot tell an example the Tutor made up from one taken
// from a source, so every example is a claim of its own group. Pure functions.
import type {
  Digest,
  DigestExample,
  DigestTable,
} from "../../libs/contract/src/server/api.schemas.ts";
import { digestText, tableLines } from "../../apps/api/src/scopes/digest/index.ts";
import type { MethodologistCase, TextbookTopicData } from "./case.ts";

/** What a claim is, for the people who read a run. */
type ClaimKind = "rule" | "table-row" | "word" | "mistake" | "angle" | "example";

/**
 * `main` claims count in the numbers of a variant. `example` claims are the examples of the work: they
 * are asked too, but kept apart, so that a good illustration is not a false alarm of the main numbers.
 */
export type ClaimGroup = "main" | "example";

export interface Claim {
  /** Unique in the case; the model's answer is keyed by it. */
  id: string;
  kind: ClaimKind;
  /** The text of the work that locates the claim: what a finding quotes. */
  quote: string;
  /** What the model is asked to confirm. */
  text: string;
  group: ClaimGroup;
}

/** The end of a sentence: `.`, `!` or `?`, with the closing quotes and brackets that may follow. */
const SENTENCE_END = /(?<=[.!?][»"')]*)\s+/u;
const HAS_WORDS = /[\p{L}\p{N}]/u;

/** The sentences of a paragraph of a rule; a piece with no letter or digit is no sentence. */
function sentences(paragraph: string): string[] {
  return paragraph
    .split(SENTENCE_END)
    .map((s) => s.trim())
    .filter((s) => HAS_WORDS.test(s));
}

/** The rows of a table in the text form of `tableLines`, without the line of column headings. */
const tableRows = (table: DigestTable): string[] => tableLines(table).slice(1);

const withNote = (text: string, note: string | undefined) => (note ? `${text} (${note})` : text);

/** The claims of one work, in the order of the work. */
class Claims {
  readonly list: Claim[] = [];

  private add(kind: ClaimKind, group: ClaimGroup, text: string, quote = text) {
    this.list.push({ id: `c${this.list.length + 1}`, kind, quote, text, group });
  }

  rules(paragraphs: string[]) {
    for (const paragraph of paragraphs)
      for (const sentence of sentences(paragraph)) this.add("rule", "main", sentence);
  }

  table(table: DigestTable | undefined) {
    for (const row of table ? tableRows(table) : []) this.add("table-row", "main", row);
  }

  examples(examples: DigestExample[] | undefined) {
    for (const e of examples ?? [])
      this.add("example", "example", `${e.target} — ${e.translation}`, e.target);
  }

  word(word: string, translation: string, note: string | undefined) {
    this.add("word", "main", withNote(`${word} — ${translation}`, note));
  }

  /** Only the right form: the wrong one is wrong on purpose. */
  mistake(right: string, note: string | undefined) {
    this.add("mistake", "main", withNote(right, note));
  }

  angle(text: string) {
    for (const sentence of sentences(text)) this.add("angle", "main", sentence);
  }
}

/**
 * The claims of a case. Never a claim: `about` (the Tutor's own framing), the map, every id, `ref`,
 * `topic`, `entry`, `blockId`, `section`, `title`, `heading` and `seeAlso`, the column headings and the
 * `changed` marks of a table, and `mistakes[].wrong`.
 */
export function extractClaims(c: MethodologistCase): Claim[] {
  const claims = new Claims();
  if (c.type === "digest") {
    for (const block of c.digest.blocks) {
      claims.rules(block.rules);
      claims.table(block.table);
      claims.examples(block.examples);
    }
    for (const m of c.digest.mistakes) claims.mistake(m.right, m.note);
    for (const w of c.digest.words) claims.word(w.word, w.translation, w.note);
  } else {
    const { createEntries, updateEntries, upsertAngles } = c.edit;
    for (const entry of [...createEntries, ...updateEntries]) {
      claims.rules(entry.rule ?? []);
      claims.table(entry.table);
      claims.examples(entry.examples);
    }
    for (const angle of upsertAngles) claims.angle(angle.text);
  }
  return claims.list;
}

/** The Textbook before the edit as plain text. */
function textbookText(textbook: TextbookTopicData[]): string {
  const lines: string[] = [];
  for (const topic of textbook) {
    lines.push(`# ${topic.title}`, "");
    for (const entry of topic.entries) {
      lines.push(`## ${entry.title}`, "", ...entry.rule.flatMap((r) => [r, ""]));
      if (entry.table) lines.push(...tableLines(entry.table), "");
      for (const e of entry.examples) lines.push(`- ${e.target} — ${e.translation}`);
      for (const angle of entry.angles) lines.push("", `${angle.heading}: ${angle.text}`);
      lines.push("");
    }
  }
  return lines.join("\n").trim();
}

const part = (title: string, body: string) => `=== ${title} ===\n${body}`;

/**
 * The text a claim must come from. A Digest case: its Sources. An edit case: the Digest, the previous
 * Digest of the Material and the Textbook before the edit, as the Methodologist of the edit reads them.
 */
export function referenceText(c: MethodologistCase): string {
  if (c.type === "digest") return c.sources.map((s) => part(s.fileName, s.text)).join("\n\n");
  const digest = (title: string, d: Digest) => part(title, digestText(d));
  return [
    digest("Digest", c.digest),
    ...(c.previousDigest ? [digest("Previous Digest", c.previousDigest)] : []),
    part("Textbook", textbookText(c.textbook)),
  ].join("\n\n");
}
