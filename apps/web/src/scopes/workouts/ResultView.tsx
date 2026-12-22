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

/** «4 слова вы теперь пишете сами.» */
export const writtenText = (written: number) =>
  `${counted(written, "слово", "слова", "слов")} вы теперь пишете сами.`;

export function ResultView({ result, onAgain, onLeave }: Actions & { result: WorkoutResult }) {
  return (
    <Card className="items-center p-6 text-center">
      <Text as="h1" variant="title">
        Готово
      </Text>
      <Text>{resultText(result)}</Text>
      {result.written > 0 && <Text>{writtenText(result.written)}</Text>}
      <div className="flex flex-wrap justify-center gap-3">
        <Button type="button" onClick={onAgain}>
          Ещё 10 минут
        </Button>
        <Button type="button" variant="outline" onClick={onLeave}>
          Закончить
        </Button>
      </div>
    </Card>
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
