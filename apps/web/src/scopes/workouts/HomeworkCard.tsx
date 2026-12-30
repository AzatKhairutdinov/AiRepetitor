// «Домашка по уроку» on the start screen: the lessons with words or rules, the newest first, each
// with a box that has a tick when its homework is done. A tap on the action of a lesson opens its
// homework; nothing starts by itself.
import { useTrainerListHomework } from "@airepetitor/contract/react-query";
import { useState } from "react";
import { TickBox } from "@/components/kit/drawn.tsx";
import { Loading } from "@/components/kit/loading.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Text } from "@/components/ui/text.tsx";
import { materialTitle } from "@/shared/labels.ts";
import { lessonNames } from "@/shared/lessonName.ts";
import { lessonNumber } from "@/shared/lessonNumber.ts";
import type {
  HomeworkLesson,
  MaterialSummary,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { Failure } from "./Failure.tsx";
import { quietClass } from "./task.tsx";

/** How many lessons the list shows before «Показать все уроки». */
const SHOWN = 7;

const ACTIONS: Record<HomeworkLesson["state"], string> = {
  new: "Начать",
  started: "Продолжить",
  done: "Посмотреть",
};

/** «Урок 3. В кафе», with the number that «Конспект» gives the lesson. */
export function lessonName(materials: readonly MaterialSummary[], lesson: HomeworkLesson) {
  return lessonNames(lessonNumber(materials, lesson.materialId), materialTitle(lesson)).list;
}

export function HomeworkCard({
  profileId,
  materials,
  empty = "Загрузите урок, и здесь появится домашка по нему.",
  onOpen,
}: {
  profileId: string;
  /** All lessons of the language, the newest first. */
  materials: readonly MaterialSummary[];
  /** What the card says with no lesson to do. */
  empty?: string;
  onOpen: (lesson: HomeworkLesson) => void;
}) {
  const { data: res, isError, refetch } = useTrainerListHomework(profileId);
  const lessons = res?.status === 200 ? res.data.items : undefined;
  const [all, setAll] = useState(false);
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <Text as="h2" variant="title">
        Домашка по уроку
      </Text>
      <Text className="text-muted-foreground">
        Прочитать, заполнить и написать своё. Без таймера, можно прерваться.
      </Text>
      {isError || (res && res.status !== 200) ? (
        <Failure
          reason="Не удалось показать уроки."
          action="Повторить"
          run={() => void refetch()}
        />
      ) : !lessons ? (
        <Loading />
      ) : lessons.length === 0 ? (
        <Text variant="muted">{empty}</Text>
      ) : (
        <>
          <ul className="m-0 flex list-none flex-col p-0">
            {(all ? lessons : lessons.slice(0, SHOWN)).map((lesson) => {
              const name = lessonName(materials, lesson);
              const done = lesson.state === "done";
              return (
                <li
                  key={lesson.materialId}
                  className="flex min-h-12 items-center gap-3 border-t border-border py-1"
                >
                  <TickBox checked={done} label={done ? "Сделана" : "Не сделана"} />
                  <Text as="span" className="min-w-0 flex-1 wrap-break-word">
                    {name}
                  </Text>
                  <Button
                    type="button"
                    variant="link"
                    size="inline"
                    aria-label={`${ACTIONS[lesson.state]}: ${name}`}
                    onClick={() => onOpen(lesson)}
                  >
                    {ACTIONS[lesson.state]}
                  </Button>
                </li>
              );
            })}
          </ul>
          {lessons.length > SHOWN && (
            <Button
              type="button"
              variant="faint"
              size="lg"
              className={quietClass}
              aria-expanded={all}
              onClick={() => setAll(!all)}
            >
              {all ? "Свернуть" : "Показать все уроки"}
            </Button>
          )}
        </>
      )}
    </section>
  );
}
