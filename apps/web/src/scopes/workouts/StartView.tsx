// The start screen of «Тренажёр»: the question, the three times with their steps, three notes and how
// well the words stuck.
import { EmptyState } from "@/components/kit/empty-state.tsx";
import { Glass } from "@/components/kit/glass.tsx";
import { PageHeader } from "@/components/kit/page-header.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card } from "@/components/ui/card.tsx";
import { ShareBar } from "@/components/ui/share-bar.tsx";
import { Text } from "@/components/ui/text.tsx";
import { counted } from "@/shared/labels.ts";
import type {
  TrainerStart,
  WordLevels,
  WorkoutMinutes,
  WorkoutStepName,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { Failure, type Problem } from "./Failure.tsx";

const CARDS: Record<WorkoutMinutes, { title: string; about: string }> = {
  10: { title: "Коротко, но до конца", about: "Слова и несколько правил." },
  30: { title: "Обычное занятие", about: "Новые слова, старые слова и несколько правил." },
  60: {
    title: "Как урок",
    about: "Всё из последнего урока и трудное из прошлых, с перерывом посередине.",
  },
};

const STEP_NAMES: Record<WorkoutStepName, string> = {
  recallWords: "Вспомнить слова",
  buildPhrase: "Собрать фразу",
  writeFromMemory: "Написать по памяти",
  practiceRule: "Потренировать правило",
  showResult: "Посмотреть итог",
};

const NOTES = [
  {
    title: "Каждое слово идёт дальше",
    text: "Слово, которое вы уже пишете сами, не возвращается к выбору перевода, пока вы его не забудете.",
  },
  {
    title: "Слов мало, это не страшно",
    text: "Приложение повторит их в разных заданиях, чтобы занятие заняло всё время, которое вы выбрали.",
  },
  {
    title: "Можно остановиться",
    text: "Закончили раньше, результат сохранится. В следующий раз начнём с того, что не успели.",
  },
];

const LEVEL_NAMES: Record<keyof WordLevels, string> = {
  recognise: "узнаёте",
  build: "собираете по частям",
  write: "пишете сами",
};
const levelClasses: Record<keyof WordLevels, string> = {
  recognise: "bg-primary/30",
  build: "bg-primary/60",
  write: "bg-primary",
};
/** The levels from the first to the last. */
const LEVELS = ["recognise", "build", "write"] as const;

/** How many words the Learner has at each level, under a heading that names their number. */
function Levels({ levels }: { levels: WordLevels }) {
  const total = LEVELS.reduce((sum, level) => sum + levels[level], 0);
  const words = counted(total, "слово", "слова", "слов");
  return (
    <Glass className="flex min-w-0 flex-col gap-4 px-6 py-6 md:px-8">
      {/* «Ваше 21 слово», but «ваши 2 слова» and «ваши 45 слов». */}
      <Text as="h2" variant="heading">
        {words.endsWith("слово") ? "Как закрепилось ваше" : "Как закрепились ваши"} {words}
      </Text>
      <ShareBar
        parts={LEVELS.map((level) => ({
          key: level,
          share: levels[level],
          className: levelClasses[level],
          label: (
            <Text as="span">
              <b>{levels[level]}</b> {LEVEL_NAMES[level]}
            </Text>
          ),
        }))}
      />
    </Glass>
  );
}

export function StartView({
  ready,
  plans,
  levels,
  allKnown,
  problem,
  onPick,
  onUpload,
}: TrainerStart & {
  /** Why the chosen session did not start. */
  problem?: Problem;
  onPick: (minutes: WorkoutMinutes) => void;
  onUpload: () => void;
}) {
  return (
    <main aria-label="Тренажёр" className="flex w-full min-w-0 flex-col gap-6 pt-5">
      <PageHeader
        size="large"
        title="Сколько у вас есть времени?"
        description={
          ready
            ? "Выберите, и занятие начнётся. Шаги всегда одни и те же, меняется только время."
            : undefined
        }
      />
      {problem && <Failure {...problem} />}
      {ready ? (
        <ul className="m-0 grid list-none gap-6 p-0 lg:grid-cols-3">
          {plans.map(({ minutes, steps }) => (
            <li key={minutes} className="row-span-4 grid min-w-0 grid-rows-subgrid">
              <Button
                type="button"
                variant="outline"
                size="card"
                className="shadow-glass"
                onClick={() => onPick(minutes)}
              >
                <Text as="span" variant="display" className="text-primary">
                  {minutes}{" "}
                  <Text as="span" variant="title" className="text-primary">
                    минут
                  </Text>
                </Text>
                <Text as="span" variant="heading">
                  {CARDS[minutes].title}
                </Text>
                <Text as="span" className="text-muted-foreground">
                  {CARDS[minutes].about}
                </Text>
                <span className="flex w-full flex-col">
                  {steps.map((s) => (
                    <span
                      key={s.step}
                      className="flex justify-between gap-3 border-t border-border py-2"
                    >
                      <Text as="span" className="min-w-0">
                        {STEP_NAMES[s.step]}
                      </Text>
                      <Text as="span" className="shrink-0 font-bold">
                        {s.minutes} мин
                      </Text>
                    </span>
                  ))}
                </span>
              </Button>
            </li>
          ))}
        </ul>
      ) : allKnown ? (
        <EmptyState title="Все слова отмечены «Знаю». Чтобы тренировать слово, верните его в «Словаре»." />
      ) : (
        <EmptyState
          title="Загрузите урок, и здесь появятся задания."
          action={
            <Button type="button" onClick={onUpload}>
              Загрузить материал
            </Button>
          }
        />
      )}
      <div className="grid gap-6 lg:grid-cols-3">
        {NOTES.map((note) => (
          <Card key={note.title} className="min-w-0 gap-2 px-7 py-6 shadow-glass">
            <Text as="h2" variant="heading">
              {note.title}
            </Text>
            <Text>{note.text}</Text>
          </Card>
        ))}
      </div>
      {/* A Learner with rules and no words has no levels to show. */}
      {ready && LEVELS.some((level) => levels[level] > 0) && <Levels levels={levels} />}
    </main>
  );
}
