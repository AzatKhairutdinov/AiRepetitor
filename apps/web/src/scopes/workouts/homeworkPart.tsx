// What the parts of «Домашка» share: the answers on the screen, the props of a part, its two sheets,
// the list of fixes and the score of «Прочитать».
import type * as React from "react";
import { Struck } from "@/components/kit/drawn.tsx";
import { SpreadRow } from "@/components/kit/spread.tsx";
import { Text } from "@/components/ui/text.tsx";
import type {
  HomeworkAnswers,
  HomeworkReading,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { Column } from "./column.tsx";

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
  /** The name of the homework, its lesson and the tabs of its parts. */
  head: React.ReactNode;
  /** What stands under the answers: a failure and «Выйти, ответы сохранятся». */
  foot: React.ReactNode;
}

/** The two sheets of «Домашка»; a narrow window shows the right one under the left one. */
export function Sheets({ left, right }: { left: React.ReactNode; right: React.ReactNode }) {
  return (
    <SpreadRow
      left={<Column className="gap-4">{left}</Column>}
      right={<Column className="gap-4">{right}</Column>}
    />
  );
}

/** One fix of «Заполнить» or «Написать»; no `was` when the Learner wrote nothing. */
interface Fix {
  /** «1, 3» for a mistake of the letter that was made twice. */
  number: number | string;
  was?: string;
  now: string;
  reason?: string;
}

/** The fixes by their numbers: what was, struck through, what is right and why. */
export function Fixes({
  fixes,
  language,
  script,
}: {
  fixes: readonly Fix[];
} & Pick<PartProps, "language" | "script">) {
  return (
    <ol className="m-0 flex list-none flex-col gap-2 p-0">
      {fixes.map(({ number, was, now, reason }) => (
        <li key={number} className="flex gap-3">
          <Text as="span" className="min-w-5 shrink-0 font-bold text-destructive">
            {number}
          </Text>
          <div className="min-w-0 wrap-break-word">
            <Text>
              {was && (
                <Struck lang={language} className="mr-2 text-muted-foreground">
                  {script(was)}
                </Struck>
              )}
              <b lang={language} className="text-primary">
                {script(now)}
              </b>
            </Text>
            {reason && <Text>{script(reason)}</Text>}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** The right answers of «Прочитать» among those that a check judged. */
export function readScore({ choices, questions }: HomeworkReading) {
  const judged = questions.filter((q) => q.right !== undefined);
  const right =
    choices.filter((c) => c.chosen === c.answer).length + judged.filter((q) => q.right).length;
  return `${right} из ${choices.length + judged.length}`;
}
