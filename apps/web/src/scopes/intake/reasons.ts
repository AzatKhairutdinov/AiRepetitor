// A relative path: scripts/s3-stack-check.ts reaches this file, and its type check has no «@/» alias.
import type { VoiceState } from "../../shared/voice/recorder.ts";

/**
 * What the upload window tells the Learner. A failed step comes with one button: «Повторить»; a
 * removed Material leaves only «Отмена» and the cross.
 */
export const REASONS = {
  start: "Не удалось начать загрузку: нет связи с сервером. Нажмите «Повторить».",
  library: "Не удалось открыть загрузку: не пришёл нужный код страницы. Нажмите «Повторить».",
  upload:
    "Не удалось загрузить файлы: пропала связь с сетью. Нажмите «Повторить» — загруженное не пропадёт.",
  confirm: "Файлы загружены, но не удалось передать их репетитору. Нажмите «Повторить».",
  cancel:
    "Не удалось удалить материал: он остался в списке. Закройте окно и удалите его кнопкой «Удалить материал».",
  removed: "Материал удалён. Закройте окно и загрузите файлы снова.",
  // The files step of the entry has no window to close: the same files go again.
  lessonRemoved: "Урок удалили, пока шла отправка. Нажмите «Повторить».",
  microphone:
    "Не удалось записать голос: нет доступа к микрофону. Разрешите доступ в настройках браузера и нажмите «Повторить».",
  recording:
    "Не удалось записать голос: микрофон не отвечает или запись не поддерживается. Нажмите «Повторить».",
  link: "Ссылки пока нельзя загрузить. Загрузите файл или вставьте текст.",
} as const;

/** The voice as the upload window shows it: a failure has its reason in words. */
export type WindowVoice =
  | Exclude<VoiceState, { kind: "failed" }>
  | { kind: "failed"; reason: string };

export function windowVoice(voice: VoiceState): WindowVoice {
  if (voice.kind !== "failed") return voice;
  const reason = voice.problem === "refused" ? REASONS.microphone : REASONS.recording;
  return { kind: "failed", reason };
}

/** The reason the API gives a Material whose upload stopped halfway; no file is left to retry. */
export const UPLOAD_INTERRUPTED = "Загрузка прервалась. Удалите материал и загрузите файл снова.";

/** An action of a lesson, e.g. «Повторить», did not reach the server. */
export const OFFLINE = "Не удалось связаться с сервером, попробуйте ещё раз";
