// Learner-facing reasons of a failed Material: on the Material card and in the Chat.
import type { MaterialFailure } from "@airepetitor/flows";

/** Reason for each failure of «Обработка материала». */
export const FAILURE_REASON: Record<MaterialFailure, string> = {
  noSourceRead: "Не удалось прочитать ни один файл",
  tutorUnavailable: "Репетитор сейчас недоступен",
  processingBroke: "Не удалось обработать материал",
};

/** An upload that stopped halfway: no file is left to retry, so the Learner deletes and starts again. */
export const UPLOAD_INTERRUPTED = "Загрузка прервалась. Удалите материал и загрузите файл снова.";

/** A wait that timed out or a step that kept failing, where the machine could not take it. */
export const PROCESSING_BROKE = FAILURE_REASON.processingBroke;

/** The app restarted and the Processing could not be started again; «Повторить» starts it. */
export const RESTART_INTERRUPTED = "Обработка прервалась из-за перезапуска";
