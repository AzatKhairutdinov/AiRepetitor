// The Digest of a Material («Карта материала»): its JSON Schema for the model, reading the
// model's answer, the Code Checks (content/checks.yaml) and the plain text the Methodologist
// reads. The shape comes from the TypeSpec model `Digest`; nothing here restates it.
import type {
  CodeChecks,
  Digest,
  DigestTable,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { MaterialsGetDigestResponse as DigestSchema } from "../../../../../libs/contract/src/server/api.zod.ts";
import { plainRussianViolations, structured, words } from "../../shared/structured.ts";

/** The Digest as the Tutor answers it: strict schema, reading the answer, its text fields. */
export const digestShape = structured<Digest>("digest", DigestSchema);

/** Code Check violations in Russian, for the Tutor to fix; empty when the Digest passes. */
export function runCodeChecks(digest: Digest, checks: CodeChecks): string[] {
  const violations: string[] = [];

  // (1) Every branch of the map leads to a block, every block is on the map.
  const blockIds = new Set(digest.blocks.map((b) => b.id));
  const mapped = new Set(digest.map.map((m) => m.blockId));
  for (const item of digest.map)
    if (!blockIds.has(item.blockId))
      violations.push(`Ветка карты «${item.title}» ведёт к блоку ${item.blockId}, которого нет.`);
  for (const block of digest.blocks)
    if (!mapped.has(block.id)) violations.push(`Блока «${block.title}» нет на карте материала.`);
  if (blockIds.size !== digest.blocks.length)
    violations.push("У блоков повторяется id: у каждого блока свой id.");

  // The main phrases repeat words of other fields: they are not counted and not checked again.
  const texts = digestShape.texts({ ...digest, keyPhrases: [] });
  // (2) Length of the whole Digest.
  const total = texts.reduce((sum, t) => sum + words(t.text).length, 0);
  if (total > checks.maxWords)
    violations.push(
      `Конспект длиннее ${checks.maxWords} слов (${total}). Сократите: оставьте главное.`,
    );

  // (3) Plain Russian, in Russian fields only.
  violations.push(...plainRussianViolations(texts, checks));
  return [...new Set(violations)];
}

/** A retelling teaches nothing: it keeps no words, typical mistakes, examples or tables. */
export function retellingOnly(digest: Digest): Digest {
  return {
    ...digest,
    blocks: digest.blocks.map(({ id, title, rules }) => ({ id, title, rules, examples: [] })),
    mistakes: [],
    words: [],
  };
}

/** A table as text lines; the changing part of a cell is in *stars*. */
export function tableLines(table: DigestTable): string[] {
  return [
    `Таблица: ${table.columns.join(" | ")}`,
    ...table.rows.map((row) =>
      row
        .map((cell) => cell.segments.map((s) => (s.changed ? `*${s.text}*` : s.text)).join(""))
        .join(" | "),
    ),
  ];
}

/** The Digest as plain text with the Learner's section names; blocks are named by title. */
export function digestText(digest: Digest): string {
  const lines: string[] = ["# О чём материал", "", digest.about, "", "# Карта материала", ""];
  for (const item of digest.map) lines.push(`- ${item.title}`);
  for (const block of digest.blocks) {
    lines.push("", `## Блок «${block.title}»`, "", ...block.rules.flatMap((r) => [r, ""]));
    if (block.table) lines.push(...tableLines(block.table), "");
    for (const example of block.examples)
      lines.push(`- ${example.target} — ${example.translation}`);
  }
  lines.push("", "# Частые ошибки", "");
  for (const m of digest.mistakes)
    lines.push(`- ${m.wrong} → ${m.right}${m.note ? ` (${m.note})` : ""}`);
  lines.push("", "# Слова", "");
  for (const w of digest.words)
    lines.push(`- ${w.word} — ${w.translation}${w.note ? ` (${w.note})` : ""}`);
  return lines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
