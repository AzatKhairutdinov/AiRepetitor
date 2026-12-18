import type { Standards } from "../../../../../libs/contract/src/client/api.schemas.ts";
import type { TeamSaveStandardsMutationResult } from "@airepetitor/contract/react-query";

/** What the page tells the Team when a save does not go through. A failed save keeps the text and offers «Повторить». */
export const REASONS = {
  conflict: "Кто-то сохранил раньше. Перезагрузите страницу.",
  rejected: "Сервер не принял правила",
  failed: "Не удалось сохранить: нет связи с сервером. Ваш текст остался на странице.",
  load: "Не удалось загрузить стандарты. Обновите страницу.",
  languages:
    "Не удалось загрузить список языков профиля, поэтому нельзя добавить пакет изучаемого языка.",
} as const;

export type SaveOutcome =
  | { kind: "saved"; standards: Standards }
  | { kind: "conflict" }
  | { kind: "failed"; reason: string };

/** Sorts the answer of a save into what the page shows: the new revision, the 409 banner or the retry banner. */
export function outcomeOf(answer: TeamSaveStandardsMutationResult): SaveOutcome {
  if (answer.status === 200) return { kind: "saved", standards: answer.data };
  if (answer.status === 409) return { kind: "conflict" };
  if (answer.status === 400)
    return { kind: "failed", reason: `${REASONS.rejected}: ${answer.data.message}` };
  return { kind: "failed", reason: REASONS.failed };
}
