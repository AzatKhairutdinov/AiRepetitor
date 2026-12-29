// The end of «Домашка»: the result of each part on the left sheet, what comes back in «Тренажёр» on
// the right one.
import type * as React from "react";
import { Doodles } from "@/components/kit/doodles.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Text } from "@/components/ui/text.tsx";
import type { Homework } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { readScore, Sheets } from "./homeworkPart.tsx";
import { wordsLabel } from "./HomeworkWrite.tsx";
import { quietClass } from "./task.tsx";

export function HomeworkResult({
  homework,
  lesson,
  script,
  head,
  foot,
  onReview,
  onLeave,
}: {
  homework: Homework;
  /** «Урок 3. В кафе». */
  lesson: string;
  script: (text: string) => string;
  /** The choice of the script of Serbian. */
  head: React.ReactNode;
  /** A failure. */
  foot: React.ReactNode;
  /** «Посмотреть ответы». */
  onReview: () => void;
  onLeave: () => void;
}) {
  const { read, gaps, write, returns = [] } = homework;
  const right = gaps!.gaps.filter((g) => g.right).length;
  const stats = [
    { label: "Прочитать", value: readScore(read!) },
    { label: "Заполнить", value: `${right} из ${gaps!.gaps.length}` },
    { label: "Написать", value: wordsLabel(write!.result?.map((p) => p.text).join("") ?? "") },
  ];
  return (
    <>
      <Sheets
        left={
          <>
            <div>
              <Text as="h1" variant="sheetTitle">
                Домашка сделана
              </Text>
              <Text variant="lead" className="wrap-break-word">
                {lesson}
              </Text>
            </div>
            {head}
            <ul className="m-0 flex list-none flex-col p-0">
              {stats.map(({ label, value }) => (
                <li
                  key={label}
                  className="flex min-h-12 items-center justify-between gap-4 border-t border-border"
                >
                  <Text as="span">{label}</Text>
                  <b>{value}</b>
                </li>
              ))}
            </ul>
            <Button type="button" size="xl" className="self-start" onClick={onLeave}>
              Готово
            </Button>
            {foot}
          </>
        }
        right={
          <>
            <Text as="h2" variant="title">
              Вернётся в «Тренажёр»
            </Text>
            <Text>
              {returns.length > 0
                ? `То, что не вышло в пропусках: ${returns.map(script).join(", ")}.`
                : right === gaps!.gaps.length
                  ? "Ничего, всё вышло с первого раза."
                  : "Ничего не вернётся."}
            </Text>
            <Button
              type="button"
              variant="link"
              size="lg"
              className={quietClass}
              onClick={onReview}
            >
              Посмотреть ответы
            </Button>
          </>
        }
      />
      {!foot && <Doodles screen="homework" place="corner" />}
    </>
  );
}
