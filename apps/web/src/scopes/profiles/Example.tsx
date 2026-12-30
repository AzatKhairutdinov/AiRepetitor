import { useEffect, useState } from "react";
import { Banner } from "@/components/kit/banner.tsx";
import { CircledButton } from "@/components/kit/circled.tsx";
import { Doodles } from "@/components/kit/doodles.tsx";
import { EntrySheet } from "@/components/kit/entry-sheet.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Text } from "@/components/ui/text.tsx";
import type { LanguageCode } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { Examples, Words } from "../../shared/study/parts.tsx";
import type { ExampleLesson } from "./exampleLessons.ts";

/** The pages, each named after the place of the app whose look it shows. */
const PAGES = ["Конспект", "Учебник", "Тренажёр"];
/** The doodles of the first two pages; the task has none. */
const PAGE_DOODLES = ["exampleWords", "exampleRule"] as const;

interface Props {
  lesson: ExampleLesson;
  language: LanguageCode;
  onClose: () => void;
}

/** «Пример»: three short pages of one lesson. Nothing of it is sent or saved. */
export function Example({ lesson, language, onClose }: Props) {
  const [page, setPage] = useState(0);
  const last = page === PAGES.length - 1;
  const doodles = PAGE_DOODLES[page];

  // A page opens at its top, also from the end of a long one.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [page]);

  return (
    <EntrySheet
      title={PAGES[page]!}
      lead="В кафе"
      doodles={doodles && <Doodles key={doodles} screen={doodles} place="example" />}
      action={last ? "Загрузить свой урок" : "Дальше"}
      onSubmit={(e) => {
        e.preventDefault();
        if (last) onClose();
        else setPage(page + 1);
      }}
      below={
        <Button type="button" variant="link" onClick={onClose}>
          Закрыть
        </Button>
      }
    >
      <Badge variant="outline">Пример</Badge>
      {page === 0 && <Words words={lesson.words} columns="one" />}
      {page === 1 && (
        <div>
          <Text as="h2" variant="subheading">
            {lesson.rule.heading}
          </Text>
          <Examples examples={[lesson.rule.example]} stacked />
        </div>
      )}
      {page === 2 && <Task task={lesson.task} language={language} />}
    </EntrySheet>
  );
}

/** The one task of the example: a gap, its choices and what the picked one gives. */
function Task({ task, language }: { task: ExampleLesson["task"]; language: LanguageCode }) {
  const [picked, setPicked] = useState<string>();
  const right = picked === task.answer;

  return (
    <div className="flex flex-col gap-4">
      <Text>Что здесь пропущено?</Text>
      <Text variant="question" lang={language} className="wrap-break-word">
        {task.before}____{task.after}
      </Text>
      {/* Room for the circles that are drawn round the choices. */}
      <div
        role="group"
        aria-label="Варианты"
        lang={language}
        className="flex flex-wrap gap-x-8 gap-y-2 px-3.5"
      >
        {task.choices.map((choice) => (
          <CircledButton
            key={choice}
            type="button"
            mark={picked !== choice ? "none" : right ? "right" : "wrong"}
            aria-pressed={picked === choice}
            aria-disabled={right}
            onClick={() => {
              if (!right) setPicked(choice);
            }}
          >
            {choice}
          </CircledButton>
        ))}
      </div>
      {picked !== undefined && !right && <Banner tone="wrong">Попробуйте ещё раз.</Banner>}
      {right && (
        <Banner tone="right" title="Верно!">
          <span lang={language}>
            {task.before}
            {task.answer}
            {task.after}
          </span>
        </Banner>
      )}
    </div>
  );
}
