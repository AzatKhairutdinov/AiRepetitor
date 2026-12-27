// The end of «Домашка»: the result of each part, and what comes back in «Тренажёр».
import { Banner } from "@/components/kit/banner.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card } from "@/components/ui/card.tsx";
import { Text } from "@/components/ui/text.tsx";
import { materialTitle } from "@/shared/labels.ts";
import type { Homework } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { readScore } from "./homeworkPart.tsx";
import { wordsLabel } from "./HomeworkWrite.tsx";
import { noticeClass } from "./task.tsx";

export function HomeworkResult({
  homework,
  script,
  onReview,
  onLeave,
}: {
  homework: Homework;
  script: (text: string) => string;
  /** «Посмотреть ответы». */
  onReview: () => void;
  onLeave: () => void;
}) {
  const { read, gaps, write, returns = [] } = homework;
  const right = gaps!.gaps.filter((g) => g.right).length;
  const stats = [
    { value: readScore(read!), label: "чтение" },
    { value: `${right} из ${gaps!.gaps.length}`, label: "пропуски" },
    { value: wordsLabel(write!.result?.map((p) => p.text).join("") ?? ""), label: "в письме" },
  ];
  return (
    <>
      <Text as="h1" variant="title">
        Домашка сделана
      </Text>
      <Text variant="muted">{materialTitle(homework)}</Text>
      <div className="grid gap-3 sm:grid-cols-3">
        {stats.map(({ value, label }) => (
          <Card key={label} className="items-center gap-1">
            <Text as="span" variant="heading">
              {value}
            </Text>
            <Text as="span" variant="muted">
              {label}
            </Text>
          </Card>
        ))}
      </div>
      <Banner tone="hint" className={noticeClass} title="Вернётся в «Тренажёр»">
        {returns.length > 0
          ? `То, что не вышло в пропусках: ${returns.map(script).join(", ")}.`
          : right === gaps!.gaps.length
            ? "Ничего, всё вышло с первого раза."
            : "Ничего не вернётся."}
      </Banner>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button type="button" variant="link" onClick={onReview}>
          Посмотреть ответы
        </Button>
        <Button type="button" size="xl" onClick={onLeave}>
          Готово
        </Button>
      </div>
    </>
  );
}
