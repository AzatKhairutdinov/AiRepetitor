import type { Standards } from "../../../../../libs/contract/src/client/api.schemas.ts";

const BOTH = ["tutor", "methodologist"] as const;

/** The standards of the page tests: short texts, so a token estimate is easy to check. */
export const STANDARDS: Standards = {
  revision: 3,
  edition: "0123456789abcdef0123456789abcdef",
  blocks: [
    {
      id: "base",
      name: "База",
      text: "Пиши просто. Одна мысль в предложении.",
      tokens: 0,
      agents: [...BOTH],
    },
    {
      id: "revise",
      name: "Правка чужого текста",
      text: "Не меняй смысл.",
      tokens: 0,
      agents: ["tutor"],
    },
    {
      id: "strict",
      name: "Строгий регистр",
      text: "Никаких штампов.",
      tokens: 0,
      agents: ["methodologist"],
    },
  ],
  replyPacks: [
    {
      code: "ru",
      name: "Русский",
      promptName: "Russian",
      text: "Отвечай по-русски.",
      tokens: 0,
      agents: [...BOTH],
    },
  ],
  learnedPacks: [
    {
      code: "sr",
      name: "Сербский",
      text: "Сербский: пиши латиницей.",
      tokens: 0,
      agents: [...BOTH],
    },
  ],
  stopWords: ["ключевой", "по сути"],
};
