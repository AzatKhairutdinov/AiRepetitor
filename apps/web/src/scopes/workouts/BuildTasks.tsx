// The tasks where the Learner builds or writes the word: «Слово из букв», «Пропуск в предложении»,
// «Собери предложение» and «Напиши слово»; and «Ответьте собеседнику», where the Learner writes or
// says a reply. «Впиши форму» and «Измени предложение» of RuleTasks.tsx use the same field.
import { useState } from "react";
import { Struck } from "@/components/kit/drawn.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Text } from "@/components/ui/text.tsx";
import { cn } from "@/lib/utils.ts";
import type {
  GapTask,
  LettersTask,
  ReplyTask,
  SentenceTask,
  WriteTask,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { Actions, judged, type KindProps, Marked, Option, Question } from "./task.tsx";
import { Heard, Quiet, type Speaking, Voice } from "./Voice.tsx";

/** A square cell of a word built from letters: the cells of the answer stand side by side. */
const cellClass =
  "-mr-px box-border inline-flex min-h-12 min-w-12 items-center justify-center border border-foreground";

/** Letters or words that the Learner puts in a row by taps, then checks. A tap takes one back. */
function Blocks({
  translation,
  blocks,
  joiner,
  letters = false,
  sent,
  verdict,
  script,
  onAnswer,
  hint,
  help,
  sheets,
}: Omit<KindProps, "task"> & {
  translation: string;
  blocks: readonly string[];
  /** What stands between two blocks of the answer. */
  joiner: string;
  /**
   * The blocks are the letters of one word: every one has its cell in the answer, so the empty
   * cells are shown, and a used one stays in its row, faded.
   */
  letters?: boolean;
}) {
  const [chosen, setChosen] = useState<number[]>([]);
  const locked = sent !== undefined;
  const size = letters ? "letter" : "choice";
  const right = judged(verdict);
  // A letter has the look of its cell; a chosen word stays blue until it is under the marker.
  const look = letters ? "ghost" : right ? "marker" : right === false ? "secondary" : "default";

  const block = (index: number) => {
    const button = (
      <Button
        type="button"
        size={size}
        variant={look}
        aria-disabled={locked}
        onClick={() => {
          if (!locked) setChosen(chosen.filter((i) => i !== index));
        }}
      >
        <span className="min-w-0">{script(blocks[index]!)}</span>
      </Button>
    );
    const marked = right === false ? <Struck className="inline-flex">{button}</Struck> : button;
    return letters ? (
      <span key={index} className={cn(cellClass, right && "bg-marker")}>
        {marked}
      </span>
    ) : (
      <span key={index} className="inline-flex min-w-0">
        {marked}
      </span>
    );
  };

  return sheets(
    <Question>{translation}</Question>,
    <>
      <div
        role="group"
        aria-label="Ваш ответ"
        className={cn("flex min-h-12 flex-wrap", !letters && "gap-2")}
      >
        {chosen.map(block)}
        {letters &&
          blocks
            .slice(chosen.length)
            .map((letter, place) => (
              <span
                key={`${chosen.length + place}-${letter}`}
                aria-hidden="true"
                className={cellClass}
              />
            ))}
      </div>
      <div role="group" aria-label="Из чего собрать" className="flex flex-wrap gap-2">
        {blocks.map((text, index) =>
          !letters && chosen.includes(index) ? null : (
            <Button
              // Two blocks can have the same text, and the blocks never change their order.
              key={`${index}-${text}`}
              type="button"
              size={size}
              variant="secondary"
              disabled={locked || chosen.includes(index)}
              onClick={() => setChosen([...chosen, index])}
            >
              <span className="min-w-0">{script(text)}</span>
            </Button>
          ),
        )}
      </div>
      {!locked && (
        <Actions hint={hint} help={help}>
          <Button
            type="button"
            size="xl"
            disabled={letters ? chosen.length < blocks.length : chosen.length === 0}
            onClick={() => onAnswer({ text: chosen.map((i) => blocks[i]).join(joiner) })}
          >
            Проверить
          </Button>
        </Actions>
      )}
    </>,
  );
}

export function Letters({ task, ...props }: KindProps<LettersTask>) {
  return (
    <Blocks {...props} translation={task.translation} blocks={task.letters} joiner="" letters />
  );
}

export function Sentence({ task, ...props }: KindProps<SentenceTask>) {
  return <Blocks {...props} translation={task.translation} blocks={task.blocks} joiner=" " />;
}

export function Gap({ task, sent, verdict, script, onAnswer, sheets }: KindProps<GapTask>) {
  return sheets(
    <div className="flex flex-col gap-2">
      <Question>
        {script(task.before)}
        {/* A right answer stands in the gap, under the marker. */}
        {judged(verdict) ? <Marked right>{script(verdict!.rightAnswers[0]!.word)}</Marked> : "____"}
        {script(task.after)}
      </Question>
      <Text variant="muted" className="wrap-break-word">
        {task.translation}
      </Text>
    </div>,
    <div className="flex flex-col gap-1">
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
    </div>,
  );
}

/**
 * The question on the left sheet, and on the right one a field for what the Learner writes.
 * «Проверить» or Enter sends it. The checked answer stands in place of the field, marked.
 */
export function Typed({
  children,
  sheets,
  note,
  sent,
  verdict,
  onAnswer,
  hint,
  help,
  speaking,
}: Pick<KindProps, "sent" | "verdict" | "onAnswer" | "hint" | "help" | "sheets"> & {
  /** The question. */
  children: React.ReactNode;
  /** A quiet line under the field: what to write. It goes away with the answer. */
  note?: string;
  /** The voice of a task that the Learner can also say. */
  speaking?: Speaking;
}) {
  const [text, setText] = useState("");
  const locked = sent !== undefined;
  const typed = Boolean(text.trim());
  // Typed text takes the place of the heard one, so the screen shows what «Проверить» checks.
  const heard = speaking && !speaking.quiet && !typed ? speaking.heard : undefined;
  const said = Boolean(sent?.checkHeard);
  const right = judged(verdict);
  return sheets(
    children,
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        // A recording on its way brings the text to check.
        if (locked || speaking?.sending) return;
        if (typed) onAnswer({ text });
        else if (heard) onAnswer({ checkHeard: true });
      }}
    >
      {said && heard && <Heard text={heard} right={right} />}
      {/* The reason why voice went off stays on the task where it did. */}
      {speaking && !locked && (!speaking.quiet || speaking.off !== undefined) && (
        <Voice
          speaking={{
            ...speaking,
            heard,
            // A new recording takes the place of the typed text too, and so does one sent again.
            onStart: () => {
              setText("");
              speaking.onStart();
            },
            onRetry: () => {
              setText("");
              speaking.onRetry();
            },
          }}
        />
      )}
      {/* A said answer is the heard text above: the empty field goes. */}
      {!said &&
        (right !== undefined && sent?.text !== undefined ? (
          <div role="group" aria-label="Ваш ответ">
            <Text variant="question" className="text-center wrap-break-word">
              <Marked right={right}>{sent.text}</Marked>
            </Text>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <Input
              variant="answer"
              // An answer that nothing checked is not struck through as a wrong one.
              className={right === false ? "line-through" : undefined}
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
            {note && !locked && (
              <Text variant="caption" className="text-center">
                {note}
              </Text>
            )}
          </div>
        ))}
      {!locked && (
        <>
          <Actions hint={hint} help={help}>
            <Button type="submit" size="xl" disabled={speaking?.sending || !(typed || heard)}>
              Проверить
            </Button>
          </Actions>
          {speaking && !speaking.quiet && <Quiet speaking={speaking} />}
        </>
      )}
    </form>,
  );
}

export function Reply({
  task,
  script,
  speaking,
  ...props
}: KindProps<ReplyTask> & { speaking: Speaking }) {
  return (
    <Typed {...props} speaking={task.noRecording ? undefined : speaking}>
      <Question foreign>{script(task.question)}</Question>
    </Typed>
  );
}

export function Write({ task, ...props }: KindProps<WriteTask>) {
  return (
    <Typed {...props}>
      <Question>{task.translation}</Question>
    </Typed>
  );
}
