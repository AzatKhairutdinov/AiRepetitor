import type { LanguageCode } from "../../../../libs/contract/src/client/api.schemas.ts";

const TRAINER_LANGUAGES: readonly LanguageCode[] = ["es", "sr", "en", "de", "fr", "it"];

/** «Тренажёр» works for this language. For the others the menu says «скоро». */
export const hasTrainer = (language: LanguageCode) => TRAINER_LANGUAGES.includes(language);
