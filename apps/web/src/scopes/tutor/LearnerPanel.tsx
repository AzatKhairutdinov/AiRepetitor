import { useTutorClassesGetLearner } from "@airepetitor/contract/react-query";
import { useState } from "react";
import { Struck } from "@/components/kit/drawn.tsx";
import { Loading } from "@/components/kit/loading.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Text } from "@/components/ui/text.tsx";
import { counted } from "@/shared/labels.ts";
import type {
  ClassMistake,
  JournalLearner,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { useClass } from "./classroom.ts";
import { Failure } from "./Failure.tsx";
import { readFailure } from "./reasons.ts";

/** Rules with a mistake: the rule name, one phrase struck through and its correction. */
function Mistakes({
  mistakes,
}: {
  mistakes: { rule: string; wrong: string; right: string; note: string }[];
}) {
  return (
    <ul className="m-0 w-full list-none p-0">
      {mistakes.map((mistake) => (
        <li key={mistake.rule} className="border-b border-border py-2">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4">
            <strong>{mistake.rule}</strong>
            <Text as="span" variant="muted">
              {mistake.note}
            </Text>
          </div>
          <Text className="flex flex-wrap items-baseline gap-x-3 wrap-break-word">
            <Struck>{mistake.wrong}</Struck>
            <span className="text-primary">{mistake.right}</span>
          </Text>
        </li>
      ))}
    </ul>
  );
}

/** «Какие ошибки у класса»: at most three, each with the learners who make it. */
export function ClassMistakes({ mistakes }: { mistakes: ClassMistake[] }) {
  return (
    <>
      <Text as="h2" variant="heading">
        Какие ошибки у класса
      </Text>
      {mistakes.length > 0 ? (
        <Mistakes mistakes={mistakes.map((m) => ({ ...m, note: m.learners.join(", ") }))} />
      ) : (
        <Text>Ошибки появятся, когда ученики начнут заниматься.</Text>
      )}
    </>
  );
}

/** What one learner gets wrong, and «Убрать из класса». */
export function LearnerPanel({
  learner,
  onRemove,
}: {
  learner: JournalLearner;
  /** Removes the learner; gives why it did not go through. */
  onRemove: () => Promise<string | undefined>;
}) {
  const { classroom } = useClass();
  const query = useTutorClassesGetLearner(classroom.id, learner.id, {
    query: { enabled: learner.entered },
  });
  const details = query.data?.status === 200 ? query.data.data : undefined;
  const unread = readFailure(query.data, query.isError);
  const [warned, setWarned] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [problem, setProblem] = useState<string>();

  async function remove() {
    setRemoving(true);
    setProblem(await onRemove());
    setRemoving(false);
  }

  return (
    <>
      <Text as="h2" variant="heading" className="wrap-break-word">
        {learner.name}
      </Text>
      {!learner.entered && <Text variant="muted">Ждём входа</Text>}
      {unread !== undefined && <Failure reason={unread} onRetry={() => void query.refetch()} />}
      {learner.entered && unread === undefined && !details && <Loading />}
      {details && (
        <>
          <Text variant="muted">Ошибки в правилах</Text>
          {details.rules.length > 0 ? (
            <Mistakes
              mistakes={details.rules.map((r) => ({
                ...r,
                note: counted(r.count, "раз", "раза", "раз"),
              }))}
            />
          ) : (
            <Text>Повторяющихся ошибок нет</Text>
          )}
          <Text variant="muted">Не даются слова</Text>
          <Text className="wrap-break-word">{details.words.join(", ") || "Таких нет"}</Text>
        </>
      )}
      {problem && <Failure reason={problem} />}
      {warned ? (
        <div className="flex flex-col items-start gap-2">
          <Text>
            Уроки останутся у ученика, но новые он получать не будет, а тренировки по ним закроются.
          </Text>
          <div className="flex flex-wrap items-center gap-4">
            <Button
              type="button"
              variant="link"
              size="flush"
              disabled={removing}
              onClick={() => void remove()}
            >
              Да, убрать
            </Button>
            <Button
              type="button"
              variant="link"
              size="flush"
              disabled={removing}
              onClick={() => setWarned(false)}
            >
              Нет
            </Button>
          </div>
        </div>
      ) : (
        <Button type="button" variant="link" size="flush" onClick={() => setWarned(true)}>
          Убрать из класса
        </Button>
      )}
    </>
  );
}
