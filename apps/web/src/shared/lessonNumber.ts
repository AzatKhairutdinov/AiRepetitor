import type { MaterialSummary } from "../../../../libs/contract/src/client/api.schemas.ts";

/**
 * The number of a lesson, «Урок N»: its place in upload order among all lessons of the language,
 * from the oldest as 1. So after a lesson is deleted, the later numbers go down. Undefined for a
 * lesson that is not in the list.
 */
export function lessonNumber(
  lessons: readonly Pick<MaterialSummary, "id">[],
  id: string,
): number | undefined {
  // The API lists the newest lesson first.
  const index = lessons.findIndex((l) => l.id === id);
  return index < 0 ? undefined : lessons.length - index;
}
