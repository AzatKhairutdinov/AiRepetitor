// Learner-facing reasons of a failed Material: on the Material card and in the Chat.
import type { MaterialFailure } from "@airepetitor/flows";

/** Reason for each failure of «Обработка материала». */
export const FAILURE_REASON: Record<MaterialFailure, string> = {
  noSourceRead: "Не удалось прочитать ни один файл",
  tutorUnavailable: "Репетитор сейчас недоступен",
  processingBroke: "Не удалось обработать материал",
};

/** A wait that timed out or a step that kept failing, where the machine could not take it. */
export const PROCESSING_BROKE = FAILURE_REASON.processingBroke;
