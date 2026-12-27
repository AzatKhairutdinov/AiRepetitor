// What the parts of «Домашка» share: the answers on the screen, the props of a part and the score
// of «Прочитать».
import type * as React from "react";
import type {
  HomeworkAnswers,
  HomeworkReading,
} from "../../../../../libs/contract/src/client/api.schemas.ts";

/** The answers as the screen holds them; a choice that is not made is -1. */
export type Draft = Required<HomeworkAnswers>;

export interface PartProps {
  draft: Draft;
  /** The learned language, for the text that is in it. */
  language: string;
  /** Shows a text of the learned language in the chosen script. */
  script: (text: string) => string;
  /** The part is on its way to the check: its answers stay as they are. */
  locked: boolean;
  onChange: (answers: HomeworkAnswers) => void;
  /** «Проверить», or «Дальше» after the check. */
  action: React.ReactNode;
}

/** The right answers of «Прочитать» among those that a check judged. */
export function readScore({ choices, questions }: HomeworkReading) {
  const judged = questions.filter((q) => q.right !== undefined);
  const right =
    choices.filter((c) => c.chosen === c.answer).length + judged.filter((q) => q.right).length;
  return `${right} из ${choices.length + judged.length}`;
}
