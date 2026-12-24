/** When a Material changes by itself, and how often the screens read it again. */
import type { ProfileMaterialsListMaterialsQueryResult } from "@airepetitor/contract/react-query";
import type { MaterialStatus } from "../../../../libs/contract/src/client/api.schemas.ts";

export const POLL_MS = 5000;

/** A Material in one of these states does not change by itself any more. */
export const FINAL_STATUSES = new Set<MaterialStatus>(["digestReady", "failed", "noLanguage"]);

/**
 * The list of lessons is read again every 5 s while a lesson in it is in processing, also when the
 * Learner has left its card, and while the server fails, so a restart does not end the reading.
 */
export function lessonsPollInterval(
  res: ProfileMaterialsListMaterialsQueryResult | undefined,
): number | false {
  if (!res) return false;
  const changes =
    res.status === 200
      ? res.data.items.some((m) => !FINAL_STATUSES.has(m.status))
      : res.status >= 500;
  return changes ? POLL_MS : false;
}
