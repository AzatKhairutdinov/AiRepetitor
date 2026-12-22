// The tasks where the Learner builds or writes the word: «Слово из букв», «Пропуск в предложении»,
// «Собери предложение» and «Напиши слово».
import { useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Text } from "@/components/ui/text.tsx";
import type {
  GapTask,
  LettersTask,
  SentenceTask,
  WriteTask,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { Option, type TaskProps, chosenClass } from "./task.tsx";

/** Letters or words that the Learner puts in a row by taps, then checks. A tap takes one back. */
function Blocks({
  blocks,
  joiner,
  slots = false,
  sent,
  verdict,
  script,
  onAnswer,
}: Omit<TaskProps, "task"> & {
  blocks: readonly string[];
  /** What stands between two blocks of the answer. */
  joiner: string;
  /** Every block has its place in the answer, so the empty places are shown. */
  slots?: boolean;
}) {
  const [chosen, setChosen] = useState<number[]>([]);
  const locked = sent !== undefined;
  return (
    <>
      <div role="group" aria-label="Ваш ответ" className="flex flex-wrap justify-center gap-2">
        {chosen.map((index) => (
          <Button
            key={index}
            type="button"
            size="tag"
            variant={chosenClass(verdict)}
            aria-disabled={locked}
            onClick={() => {
              if (!locked) setChosen(chosen.filter((i) => i !== index));
            }}
          >
            <span className="min-w-0">{script(blocks[index]!)}</span>
          </Button>
        ))}
        {slots &&
          blocks
            .slice(chosen.length)
            .map((block, place) => (
              <span
                key={`${chosen.length + place}-${block}`}
                aria-hidden="true"
                className="h-10 w-8 border-b-2 border-input"
              />
            ))}
      </div>
      <div
        role="group"
        aria-label="Из чего собрать"
        className="flex flex-wrap justify-center gap-2"
      >
        {blocks.map((block, index) => (
          <Button
            // Two blocks can have the same text, and the blocks never change their order.
            key={`${index}-${block}`}
            type="button"
            size="tag"
            variant="secondary"
            disabled={locked || chosen.includes(index)}
            onClick={() => setChosen([...chosen, index])}
          >
            <span className="min-w-0">{script(block)}</span>
          </Button>
        ))}
      </div>
      {!locked && (
        <Button
          type="button"
          className="self-end"
          disabled={slots ? chosen.length < blocks.length : chosen.length === 0}
          onClick={() => onAnswer({ text: chosen.map((i) => blocks[i]).join(joiner) })}
        >
          Проверить
        </Button>
      )}
    </>
  );
}

/** The Russian text the Learner builds or writes in the learned language. */
function Meaning({ text }: { text: string }) {
  return (
    <Text variant="title" className="text-center wrap-break-word">
      {text}
    </Text>
  );
}

export function Letters({ task, ...props }: TaskProps<LettersTask>) {
  return (
    <>
      <Meaning text={task.translation} />
      <Blocks {...props} blocks={task.letters} joiner="" slots />
    </>
  );
}

export function Sentence({ task, ...props }: TaskProps<SentenceTask>) {
  return (
    <>
      <Meaning text={task.translation} />
      <Blocks {...props} blocks={task.blocks} joiner=" " />
    </>
  );
}

export function Gap({ task, sent, verdict, script, onAnswer }: TaskProps<GapTask>) {
  return (
    <>
      <Text variant="title" className="text-center wrap-break-word">
        {script(task.before)}____{script(task.after)}
      </Text>
      <Text variant="muted" className="text-center wrap-break-word">
        {task.translation}
      </Text>
      <div className="flex flex-wrap justify-center gap-3">
        {task.options.map((option) => (
          <Option
            key={option}
            label={script(option)}
            chosen={option === sent?.choice}
            right={option === verdict?.rightAnswers[0]?.word}
            locked={sent !== undefined}
            verdict={verdict}
            onPick={() => onAnswer({ choice: option })}
          />
        ))}
      </div>
    </>
  );
}

export function Write({ task, sent, onAnswer }: TaskProps<WriteTask>) {
  const [text, setText] = useState("");
  const locked = sent !== undefined;
  return (
    <>
      <Meaning text={task.translation} />
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (!locked && text.trim()) onAnswer({ text });
        }}
      >
        <Input
          aria-label="Ваш ответ"
          value={text}
          onChange={(event) => setText(event.target.value)}
          readOnly={locked}
          maxLength={1000}
          // The phone does not change the word that the Learner writes.
          autoCapitalize="none"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
        />
        {!locked && (
          <Button type="submit" className="self-end" disabled={!text.trim()}>
            Проверить
          </Button>
        )}
      </form>
    </>
  );
}
