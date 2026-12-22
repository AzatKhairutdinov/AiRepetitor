// «Готово»: what the session gave.
import { useTrainerGetResult } from "@airepetitor/contract/react-query";
import { Loading } from "@/components/kit/loading.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card } from "@/components/ui/card.tsx";
import { Text } from "@/components/ui/text.tsx";
import { counted } from "@/shared/labels.ts";
import type { WorkoutResult } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { Failure } from "./Failure.tsx";

interface Actions {
  /** «Ещё 10 минут». */
  onAgain: () => void;
  /** «Закончить»: back to the start screen. */
  onLeave: () => void;
}

/** «14 заданий за 10 минут. 12 верных с первого раза.» */
export const resultText = ({ tasks, minutes, rightFirst }: WorkoutResult) =>
  `${counted(tasks, "задание", "задания", "заданий")} за ${counted(minutes, "минуту", "минуты", "минут")}. ` +
  `${counted(rightFirst, "верное", "верных", "верных")} с первого раза.`;

export function ResultView({ result, onAgain, onLeave }: Actions & { result: WorkoutResult }) {
  return (
    // The right side is the place of «Что вернётся», which comes later.
    <div className="grid gap-6 lg:grid-cols-11">
      <Card className="min-w-0 p-6 shadow-glass md:p-11 lg:col-span-5">
        <Text as="h1" variant="hero">
          Готово
        </Text>
        <Text variant="lead">{resultText(result)}</Text>
        {result.written > 0 && (
          <Text variant="lead" className="text-foreground">
            <b>{counted(result.written, "слово", "слова", "слов")}</b> вы теперь пишете сами.
          </Text>
        )}
        <div className="flex flex-wrap gap-3 pt-6">
          <Button type="button" size="xl" onClick={onAgain}>
            Ещё 10 минут
          </Button>
          <Button type="button" variant="tint" size="xl" onClick={onLeave}>
            Закончить
          </Button>
        </div>
      </Card>
    </div>
  );
}

export function ResultScreen({
  profileId,
  workoutId,
  ...actions
}: Actions & { profileId: string; workoutId: string }) {
  const { data: res, isError, refetch } = useTrainerGetResult(profileId, workoutId);
  if ((isError && !res) || (res && res.status !== 200))
    return (
      <Failure
        reason="Не удалось показать итог. Ваши ответы сохранены."
        action="Повторить"
        run={() => void refetch()}
      />
    );
  if (!res) return <Loading />;
  return <ResultView result={res.data} {...actions} />;
}
