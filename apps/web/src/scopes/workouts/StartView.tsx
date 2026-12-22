// The start screen of «Тренажёр»: the question, the three times with their steps, how well the words
// stuck and three notes.
import { EmptyState } from "@/components/kit/empty-state.tsx";
import { PageHeader } from "@/components/kit/page-header.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Text } from "@/components/ui/text.tsx";
import type {
  TrainerStart,
  WordLevels,
  WorkoutMinutes,
  WorkoutStepName,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { Failure, type Problem } from "./Failure.tsx";

const CARDS: Record<WorkoutMinutes, { title: string; about: string }> = {
  10: { title: "Коротко, но до конца", about: "5 слов и одно правило. Около 14 заданий." },
  30: {
    title: "Обычное занятие",
    about: "Новые слова, старые слова и одно-два правила. Около 40 заданий.",
  },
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
  recognise: "fill-primary/30",
  build: "fill-primary/60",
  write: "fill-primary",
};
/** The levels from the first to the last. */
const LEVELS = ["recognise", "build", "write"] as const;

/** «Как закрепились ваши слова»: a bar of the words at each level, with their numbers. */
function Levels({ levels }: { levels: WordLevels }) {
  const total = LEVELS.reduce((sum, level) => sum + levels[level], 0);
  const share = (level: keyof WordLevels) => (levels[level] / total) * 100;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Text as="h2" variant="subheading">
        Как закрепились ваши слова
      </Text>
      <svg
        aria-hidden="true"
        viewBox="0 0 100 1"
        preserveAspectRatio="none"
        className="h-3 w-full rounded-full"
      >
        {LEVELS.map((level, i) => (
          <rect
            key={level}
            x={LEVELS.slice(0, i).reduce((sum, before) => sum + share(before), 0)}
            width={share(level)}
            height="1"
            className={levelClasses[level]}
          />
        ))}
      </svg>
      <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0">
        {LEVELS.map((level) => (
          <li key={level} className="flex items-center gap-2">
            <svg aria-hidden="true" viewBox="0 0 1 1" className="size-3 shrink-0 rounded-sm">
              <rect width="1" height="1" className={levelClasses[level]} />
            </svg>
            <Text as="span" variant="small">
              {levels[level]} {LEVEL_NAMES[level]}
            </Text>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function StartView({
  ready,
  plans,
  levels,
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
    <main aria-label="Тренажёр" className="flex w-full min-w-0 flex-col gap-6">
      <PageHeader
        title="Сколько у вас есть времени?"
        description={
          ready
            ? "Выберите, и занятие начнётся. Шаги всегда одни и те же, меняется только время."
            : undefined
        }
      />
      {problem && <Failure {...problem} />}
      {ready ? (
        <ul className="m-0 grid list-none gap-4 p-0 md:grid-cols-3">
          {plans.map(({ minutes, steps }) => (
            <li key={minutes} className="flex min-w-0">
              <Button type="button" variant="outline" size="card" onClick={() => onPick(minutes)}>
                <Text as="span" variant="title">
                  {minutes} минут
                </Text>
                <Text as="span" variant="subheading">
                  {CARDS[minutes].title}
                </Text>
                <Text as="span" variant="muted">
                  {CARDS[minutes].about}
                </Text>
                <span className="mt-2 flex w-full flex-col gap-1">
                  {steps.map((s) => (
                    <span key={s.step} className="flex justify-between gap-2">
                      <Text as="span" variant="small" className="min-w-0">
                        {STEP_NAMES[s.step]}
                      </Text>
                      <Text as="span" variant="muted" className="shrink-0">
                        {s.minutes} мин
                      </Text>
                    </span>
                  ))}
                </span>
              </Button>
            </li>
          ))}
        </ul>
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
      {ready && <Levels levels={levels} />}
      <div className="grid gap-4 md:grid-cols-3">
        {NOTES.map((note) => (
          <div key={note.title} className="flex min-w-0 flex-col gap-1">
            <Text as="h2" variant="subheading">
              {note.title}
            </Text>
            <Text variant="muted">{note.text}</Text>
          </div>
        ))}
      </div>
    </main>
  );
}
