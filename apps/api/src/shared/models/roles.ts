import type { Env } from "../env.ts";
import type { ModelConfig } from "./chat.ts";

const DEEPINFRA = "https://api.deepinfra.com/v1/openai";
const OPENAI = "https://api.openai.com/v1";

/**
 * The model of the lesson, from settings. It checks the files (ADR 0042) and writes «Конспект» and
 * the lesson words (ADR 0044).
 */
export const lessonModel = (env: Env): ModelConfig => ({
  baseUrl: env.LESSON_BASE_URL || OPENAI,
  model: env.LESSON_MODEL || "gpt-6.2-sol",
  apiKey: env.OPENAI_API_KEY,
  openai: true,
});

/** The Tutor's model, from settings. */
export const tutorModel = (env: Env): ModelConfig => ({
  baseUrl: env.TUTOR_BASE_URL || DEEPINFRA,
  model: env.TUTOR_MODEL || "deepseek-ai/DeepSeek-V4.1-Flash",
  apiKey: env.DEEPINFRA_API_KEY,
});

/** The Methodologist's model, from settings. */
export const methodologistModel = (env: Env): ModelConfig => ({
  baseUrl: env.METHODOLOGIST_BASE_URL || DEEPINFRA,
  model: env.METHODOLOGIST_MODEL || "Qwen/Qwen3.6-27B",
  apiKey: env.DEEPINFRA_API_KEY,
});

/**
 * The Methodologist of Textbook edits. The same model as for the Digest: on «Урок 1» DeepSeek V4.1
 * Flash contradicted itself between rounds and never accepted an edit.
 */
export const textbookMethodologistModel = (env: Env): ModelConfig => ({
  baseUrl: env.TEXTBOOK_METHODOLOGIST_BASE_URL || DEEPINFRA,
  model: env.TEXTBOOK_METHODOLOGIST_MODEL || "Qwen/Qwen3.6-27B",
  apiKey: env.DEEPINFRA_API_KEY,
});

/** The picture service. It takes the size and the mode of a picture only in DeepInfra's own API. */
export const drawingModel = (env: Env): ModelConfig => ({
  baseUrl: "https://api.deepinfra.com/v1/inference",
  model: "PrunaAI/p-image-2",
  apiKey: env.DEEPINFRA_API_KEY,
});

/** The second model, which looks at each drawn picture. */
export const pictureCheckModel = (env: Env): ModelConfig => ({
  baseUrl: DEEPINFRA,
  model: "Qwen/Qwen3-VL-30B-A3B-Instruct",
  apiKey: env.DEEPINFRA_API_KEY,
});

/** The speech recognition of «Переведите вслух» and of a said reply. */
export const speechModel = (env: Env): ModelConfig => ({
  baseUrl: DEEPINFRA,
  model: "openai/whisper-large-v3-turbo",
  apiKey: env.DEEPINFRA_API_KEY,
});

/** Revision rounds after the Methodologist (REVISION_ROUNDS, default 1). */
export function revisionRounds(env: Env): number {
  const n = Number(env.REVISION_ROUNDS ?? "1");
  return Number.isInteger(n) && n >= 0 ? n : 1;
}
