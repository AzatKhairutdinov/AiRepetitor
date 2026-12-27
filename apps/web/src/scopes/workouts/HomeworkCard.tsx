// The «Домашка» card of the start screen: the lessons with words or rules, the newest first. A tap
// on a lesson opens its homework; nothing starts by itself.
import { useTrainerListHomework } from "@airepetitor/contract/react-query";
import { Loading } from "@/components/kit/loading.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card } from "@/components/ui/card.tsx";
import { Text } from "@/components/ui/text.tsx";
import { materialTitle } from "@/shared/labels.ts";
import type { HomeworkLesson } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { Failure } from "./Failure.tsx";

const ACTIONS: Record<HomeworkLesson["state"], string> = {
  new: "Начать",
  started: "Продолжить",
  done: "Посмотреть",
};

const stateLabel = ({ state, doneAt }: HomeworkLesson) =>
  state === "new"
    ? "Новая"
    : state === "started"
      ? "Начата, ответы сохранены"
      : `Сделана ${new Date(doneAt!).toLocaleDateString("ru-RU", { day: "numeric", month: "long" })}`;

export function HomeworkCard({
  profileId,
  onOpen,
}: {
  profileId: string;
  onOpen: (lesson: HomeworkLesson) => void;
}) {
  const { data: res, isError, refetch } = useTrainerListHomework(profileId);
  const lessons = res?.status === 200 ? res.data.items : undefined;
  return (
    <Card className="h-full min-w-0 gap-3 px-6 pt-8 pb-6 shadow-glass md:px-8">
      <Text as="h2" variant="hero" className="text-primary">
        Домашка
      </Text>
      <Text as="h3" variant="heading">
        Полчаса спокойной работы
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
        <Text variant="muted">Загрузите урок, и здесь появится домашка по нему.</Text>
      ) : (
        <ul className="m-0 flex max-h-72 list-none flex-col overflow-y-auto p-0">
          {lessons.map((lesson) => (
            <li
              key={lesson.materialId}
              className="flex items-center justify-between gap-3 border-t border-border py-2"
            >
              <div className="min-w-0">
                <Text className="font-semibold wrap-break-word">{materialTitle(lesson)}</Text>
                <Text variant="muted">{stateLabel(lesson)}</Text>
              </div>
              <Button
                type="button"
                size="sm"
                variant="tint"
                aria-label={`${ACTIONS[lesson.state]}: ${materialTitle(lesson)}`}
                onClick={() => onOpen(lesson)}
              >
                {ACTIONS[lesson.state]}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
