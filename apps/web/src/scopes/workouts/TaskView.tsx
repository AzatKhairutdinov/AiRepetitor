// One task of a session and the check of its answer. «Выбор перевода», «Найди пары» and «Верно или
// нет» are here, the tasks where the Learner builds or writes the word are in BuildTasks.tsx.
import { Fragment, useState } from "react";
import { Banner } from "@/components/kit/banner.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Text } from "@/components/ui/text.tsx";
import type {
  AnswerVerdict,
  ChoiceTask,
  PairsTask,
  TrueFalseTask,
  WorkoutTask,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { Gap, Letters, Sentence, Write } from "./BuildTasks.tsx";
import { type Pairing, type Side, tapPair } from "./pairs.ts";
import { Option, type TaskProps } from "./task.tsx";

const INSTRUCTIONS: Record<WorkoutTask["kind"], string> = {
  choice: "Выберите перевод",
  pairs: "Найдите пары",
  trueFalse: "Верно или нет?",
  letters: "Соберите слово из букв",
  gap: "Вставьте слово",
  sentence: "Соберите предложение",
  write: "Напишите слово",
};

function Choice({ task, sent, verdict, script, onAnswer }: TaskProps<ChoiceTask>) {
  const right = verdict?.rightAnswers[0]?.translation;
  return (
    <>
      <Text variant="title" className="text-center wrap-break-word">
        {script(task.word)}
      </Text>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {task.options.map((option) => (
          <Option
            key={option}
            label={option}
            chosen={option === sent?.choice}
            right={option === right}
            locked={sent !== undefined}
            verdict={verdict}
            onPick={() => onAnswer({ choice: option })}
          />
        ))}
      </div>
    </>
  );
}

function TrueFalse({ task, sent, verdict, script, onAnswer }: TaskProps<TrueFalseTask>) {
  return (
    <>
      <Text variant="title" className="text-center wrap-break-word">
        {script(task.word)} = {task.translation}
      </Text>
      <div className="flex flex-wrap justify-center gap-3">
        {[true, false].map((isTrue) => (
          <Option
            key={String(isTrue)}
            label={isTrue ? "Верно" : "Неверно"}
            chosen={sent?.isTrue === isTrue}
            locked={sent !== undefined}
            verdict={verdict}
            onPick={() => onAnswer({ isTrue })}
          />
        ))}
      </div>
    </>
  );
}

function Pairs({ task, sent, verdict, script, onAnswer }: TaskProps<PairsTask>) {
  const [{ pairs, picked }, setPairing] = useState<Pairing>({ pairs: {} });

  const tap = (side: Side, index: number) => {
    if (sent) return;
    const next = tapPair({ pairs, picked }, side, index);
    setPairing(next);
    // The last pair is the answer: the translation of each word, in the order of the words.
    if (Object.keys(next.pairs).length === task.words.length)
      onAnswer({ pairs: task.words.map((_, word) => task.translations[next.pairs[word]!]!) });
  };

  const option = (side: Side, index: number, text: string) => {
    const word =
      side === "word"
        ? index in pairs
          ? index
          : undefined
        : task.words.findIndex((_, i) => pairs[i] === index);
    const paired = word !== undefined && word >= 0;
    const chosen = paired || (picked?.side === side && picked.index === index);
    const right = paired && sent?.pairs?.[word] === verdict?.rightAnswers[word]?.translation;
    return (
      <Button
        type="button"
        size="tag"
        variant={!chosen ? "secondary" : verdict && !right ? "destructive" : "default"}
        aria-pressed={chosen}
        aria-disabled={sent !== undefined}
        onClick={() => tap(side, index)}
      >
        <span className="min-w-0">{text}</span>
        {/* The same number on a word and on a translation shows the pair. */}
        {paired && <Badge variant="secondary">{word + 1}</Badge>}
      </Button>
    );
  };

  return (
    <div className="grid grid-cols-2 gap-3">
      {task.words.map((word, i) => (
        <Fragment key={word}>
          {option("word", i, script(word))}
          {option("translation", i, task.translations[i]!)}
        </Fragment>
      ))}
    </div>
  );
}

export function TaskView(props: TaskProps) {
  const { task } = props;
  return (
    <>
      <Text as="h1" variant="muted">
        {INSTRUCTIONS[task.kind]}
      </Text>
      {task.kind === "choice" && <Choice {...props} task={task} />}
      {task.kind === "trueFalse" && <TrueFalse {...props} task={task} />}
      {task.kind === "pairs" && <Pairs {...props} task={task} />}
      {task.kind === "letters" && <Letters {...props} task={task} />}
      {task.kind === "gap" && <Gap {...props} task={task} />}
      {task.kind === "sentence" && <Sentence {...props} task={task} />}
      {task.kind === "write" && <Write {...props} task={task} />}
    </>
  );
}

/** Whether the answer is right; after a wrong one, the right answer. */
export function Verdict({
  verdict,
  script,
}: {
  verdict: AnswerVerdict;
  script: (text: string) => string;
}) {
  if (verdict.correct) return <Banner tone="right" title="Верно, запомнили" />;
  const lines = verdict.rightAnswers.map((r) => `${script(r.word)} — ${r.translation}`);
  if (lines.length === 1)
    return <Banner tone="wrong" className="wrap-break-word" title={`Правильно: ${lines[0]}`} />;
  return (
    <Banner tone="wrong" className="wrap-break-word" title="Правильно:">
      {lines.map((line) => (
        <div key={line}>{line}</div>
      ))}
    </Banner>
  );
}
