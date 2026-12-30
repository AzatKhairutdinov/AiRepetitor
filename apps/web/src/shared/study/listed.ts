import type { TextbookEntry } from "../../../../../libs/contract/src/client/api.schemas.ts";

/**
 * The examples of an Entry of «Учебник» that are listed by themselves: those that the rows of its
 * `simple` table or the branches of its fork do not show.
 */
export function listedExamples({ view, examples }: Pick<TextbookEntry, "view" | "examples">) {
  const shown = new Set([
    ...(view?.fork?.branches.map((b) => b.example) ?? []),
    ...(view?.kind === "simple"
      ? (view.table?.rows.flat().map((c) => c.segments.map((s) => s.text).join("")) ?? [])
      : []),
  ]);
  return examples.filter((e) => !shown.has(e.target));
}
