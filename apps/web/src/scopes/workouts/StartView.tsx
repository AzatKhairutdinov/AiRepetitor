// The start screen of «Тренажёр»: two sheets of the notebook. On the left are the two times with how
// much each holds and how well the words stuck, on the right «Домашка по уроку».
import { Doodles } from "@/components/kit/doodles.tsx";
import { EmptyState } from "@/components/kit/empty-state.tsx";
import { Spread, SpreadRow } from "@/components/kit/spread.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Text } from "@/components/ui/text.tsx";
import { counted } from "@/shared/labels.ts";
import type {
  TrainerStart,
  WordLevels,
  WorkoutMinutes,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { Column } from "./column.tsx";
import { Failure, type Problem } from "./Failure.tsx";

/** What a time holds: «около 15 слов, 1–2 правила». */
function planLabel({ words, minRules, maxRules }: TrainerStart["plans"][number]) {
  // «Около» takes the genitive: «около 21 слова», «около 22 слов».
  const about = `около ${counted(words, "слова", "слов", "слов")}`;
  if (!maxRules) return about;
  const rules = counted(maxRules, "правило", "правила", "правил");
  return `${about}, ${minRules === maxRules ? rules : `${minRules}–${rules}`}`;
}

const LEVEL_NAMES: Record<keyof WordLevels, string> = {
  recognise: "узнаёте",
  build: "собираете из букв",
  write: "пишете сами",
};
/** The levels from the first to the last. */
const LEVELS = ["recognise", "build", "write"] as const;

/** How many words the Learner has at each level, under a heading that names their number. */
function Levels({ levels }: { levels: WordLevels }) {
  const total = LEVELS.reduce((sum, level) => sum + levels[level], 0);
  const words = counted(total, "слово", "слова", "слов");
  return (
    <section className="flex flex-col gap-2">
      {/* «Закрепилось 21 слово», but «закрепились 2 слова» and «закрепились 45 слов». */}
      <Text as="h2" variant="title">
        {words.endsWith("слово") ? "Как закрепилось" : "Как закрепились"} {words}
      </Text>
      <ul className="m-0 flex list-none flex-col p-0">
        {LEVELS.map((level) => (
          <li key={level} className="flex min-h-12 items-center gap-4">
            <Text as="span" variant="subheading" className="w-9 shrink-0 text-primary">
              {levels[level]}
            </Text>
            <Text as="span">{LEVEL_NAMES[level]}</Text>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function StartView({
  ready,
  plans,
  levels,
  allKnown,
  closed,
  classNotebook,
  problem,
  homework,
  onPick,
  onUpload,
}: TrainerStart & {
  /** The notebook of a class: its lessons come from the Tutor, so it offers no upload. */
  classNotebook?: boolean;
  /** «Домашка по уроку». It stands also when the sessions have nothing to ask. */
  homework: React.ReactNode;
  /** Why the chosen session did not start. */
  problem?: Problem;
  onPick: (minutes: WorkoutMinutes) => void;
  onUpload: () => void;
}) {
  return (
    <main aria-label="Тренажёр" className="flex w-full min-w-0 flex-col">
      <Spread>
        <SpreadRow
          left={
            <Column className="gap-6">
              <Text as="h1" variant="sheetTitle">
                Тренажёр
              </Text>
              {problem && <Failure {...problem} />}
              {ready ? (
                <ul className="m-0 flex list-none flex-col p-0">
                  {plans.map((plan) => (
                    <li
                      key={plan.minutes}
                      className="flex items-center justify-between gap-4 border-t border-border py-4"
                    >
                      <div className="min-w-0">
                        <Text variant="question">{`${plan.minutes} минут`}</Text>
                        <Text className="text-muted-foreground">{planLabel(plan)}</Text>
                      </div>
                      <Button
                        type="button"
                        size="lg"
                        aria-label={`Начать: ${plan.minutes} минут`}
                        onClick={() => onPick(plan.minutes)}
                      >
                        Начать
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : allKnown ? (
                <EmptyState title="Все слова отмечены «Знаю». Чтобы тренировать слово, верните его в «Словаре»." />
              ) : classNotebook ? (
                <EmptyState title="Задания появятся, когда преподаватель выдаст урок." />
              ) : closed ? (
                <EmptyState
                  title="Тренировки по урокам класса закрыты. Загрузите свой урок, и здесь появятся задания."
                  action={
                    <Button type="button" onClick={onUpload}>
                      Загрузить урок
                    </Button>
                  }
                />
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
              {/* A Learner with rules and no words has no levels to show. */}
              {ready && LEVELS.some((level) => levels[level] > 0) && <Levels levels={levels} />}
            </Column>
          }
          right={<Column>{homework}</Column>}
        />
        {/* With nothing to train, the empty sheets have room for a drawing. */}
        {!ready && !problem && <Doodles screen="trainer" place="corner" />}
      </Spread>
    </main>
  );
}
