// The stored texts that a fix of one rule changes («Здесь ошибка», ruleCheck.ts). `rule_check`
// keeps them as they were and as the fix wrote them; «Учебник» reads them to know whether a fix can
// still be taken back.
import type { textbookAngle, textbookEntry } from "../../db/schema.ts";
import type { StoredDigest } from "../digest/index.ts";

/** The columns of an Entry that a fix may write. */
export type EntryText = Pick<
  typeof textbookEntry.$inferSelect,
  "id" | "rule" | "viewJson" | "tableJson" | "examples" | "exceptions"
>;

/** A note of an Entry under «Почему?», from one Material. */
export type AngleText = Pick<
  typeof textbookAngle.$inferSelect,
  "entryId" | "materialId" | "heading" | "text"
>;

/** A block of «Конспект», as its lesson stores it. */
interface BlockText {
  materialId: string;
  block: StoredDigest["blocks"][number];
}

export interface FixTexts {
  entries: EntryText[];
  angles: AngleText[];
  blocks: BlockText[];
}

export const entryText = ({
  id,
  rule,
  viewJson,
  tableJson,
  examples,
  exceptions,
}: EntryText): EntryText => ({ id, rule, viewJson, tableJson, examples, exceptions });

interface TextbookRows {
  entries: readonly EntryText[];
  angles: readonly AngleText[];
}

/** Whether «Учебник» still holds these texts. */
export function textbookHolds(rows: TextbookRows, texts: FixTexts): boolean {
  return (
    texts.entries.every((expected) => {
      const row = rows.entries.find((e) => e.id === expected.id);
      return row && JSON.stringify(entryText(row)) === JSON.stringify(entryText(expected));
    }) &&
    texts.angles.every((expected) => {
      const row = rows.angles.find(
        (a) => a.entryId === expected.entryId && a.materialId === expected.materialId,
      );
      return row?.heading === expected.heading && row.text === expected.text;
    })
  );
}

/**
 * Block id → the newest check whose fix of this rule of «Конспект» can still be taken back: that of
 * a fix that changed the block, or that was made from it. `checks` are those fixes, the oldest
 * first; `blocks` are those that the lesson of `materialId` stores, written at `writtenAt`.
 */
export function openBlockFixes(
  checks: readonly { id: string; ruleRef: string; afterJson: string | null; createdAt: Date }[],
  materialId: string,
  blocks: StoredDigest["blocks"],
  writtenAt: Date,
  rows: TextbookRows,
): Record<string, string> {
  const open: Record<string, string> = {};
  for (const check of checks) {
    const after = JSON.parse(check.afterJson!) as FixTexts;
    const own = after.blocks.filter((b) => b.materialId === materialId).map((b) => b.block);
    const held = own.every(
      (block) => JSON.stringify(blocks.find((b) => b.id === block.id)) === JSON.stringify(block),
    );
    if (!held || !textbookHolds(rows, after)) continue;
    // The ref of a rule of «Учебник» is an Entry id, with no lesson in it.
    const [lesson, pressed] = check.ruleRef.split("/");
    for (const block of own) open[block.id] = check.id;
    // After a redo, the id of the pressed block may name another rule.
    if (lesson === materialId && pressed && check.createdAt >= writtenAt) open[pressed] = check.id;
  }
  return open;
}

/**
 * Entry id → the newest check whose fix of this Entry can still be taken back: that of a fix that
 * changed the Entry, or that was made from it. `checks` are those fixes, the oldest first.
 */
export function openFixes(
  checks: readonly { id: string; ruleRef: string; afterJson: string | null }[],
  rows: TextbookRows,
): Map<string, string> {
  const open = new Map<string, string>();
  for (const check of checks) {
    const after = JSON.parse(check.afterJson!) as FixTexts;
    if (!textbookHolds(rows, after)) continue;
    // The ref of a rule of «Конспект» is no Entry id, so it marks no Entry.
    for (const id of [
      check.ruleRef,
      ...after.entries.map((e) => e.id),
      ...after.angles.map((a) => a.entryId),
    ])
      open.set(id, check.id);
  }
  return open;
}
