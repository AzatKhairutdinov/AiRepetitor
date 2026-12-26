// The tasks where the Learner builds or writes the word: «Слово из букв», «Пропуск в предложении»,
// «Собери предложение» and «Напиши слово»; and «Ответьте собеседнику», where the Learner writes or
// says a reply. «Впиши форму» and «Измени предложение» of RuleTasks.tsx use the same field.
import { useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Text } from "@/components/ui/text.tsx";
import type {
  GapTask,
  LettersTask,
  ReplyTask,
  SentenceTask,
  WriteTask,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { Actions, Option, Stage, type TaskProps, chosenClass } from "./task.tsx";
import { Heard, Quiet, type Speaking, Voice } from "./Voice.tsx";

/** The quiet line of a task: what the Learner builds or writes in the learned language. */
export function Meaning({ text }: { text: string }) {
  return (
    <Text variant="muted" className="text-center wrap-break-word">
      {text}
    </Text>
  );
}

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
}: Omit<TaskProps, "task"> & {
  translation: string;
  blocks: readonly string[];
  /** What stands between two blocks of the answer. */
  joiner: string;
  /**
   * The blocks are the letters of one word: every one has its place in the answer, so the empty
   * places are shown, and a used one stays in its row, faded.
   */
  letters?: boolean;
}) {
  const [chosen, setChosen] = useState<number[]>([]);
  const locked = sent !== undefined;
  const size = letters ? "letter" : "choice";
  // A letter gets the colour of a choice only with its check.
  const look = letters && !verdict ? "secondary" : chosenClass(verdict);
  return (
    <>
      <Stage>
        <Meaning text={translation} />
        <div role="group" aria-label="Ваш ответ" className="flex flex-wrap justify-center gap-2">
          {chosen.map((index) => (
            <Button
              key={index}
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
          ))}
          {letters &&
            blocks
              .slice(chosen.length)
              .map((block, place) => (
                <span
                  key={`${chosen.length + place}-${block}`}
                  aria-hidden="true"
                  className="box-border h-12 w-11 rounded-xl border-2 border-primary/30 bg-card"
                />
              ))}
        </div>
        <div
          role="group"
          aria-label="Из чего собрать"
          className="flex flex-wrap justify-center gap-2"
        >
          {blocks.map((block, index) =>
            !letters && chosen.includes(index) ? null : (
              <Button
                // Two blocks can have the same text, and the blocks never change their order.
                key={`${index}-${block}`}
                type="button"
                size={size}
                variant="secondary"
                disabled={locked || chosen.includes(index)}
                onClick={() => setChosen([...chosen, index])}
              >
                <span className="min-w-0">{script(block)}</span>
              </Button>
            ),
          )}
        </div>
      </Stage>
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
    </>
  );
}

export function Letters({ task, ...props }: TaskProps<LettersTask>) {
  return (
    <Blocks {...props} translation={task.translation} blocks={task.letters} joiner="" letters />
  );
}

export function Sentence({ task, ...props }: TaskProps<SentenceTask>) {
  return <Blocks {...props} translation={task.translation} blocks={task.blocks} joiner=" " />;
}

export function Gap({ task, sent, verdict, script, onAnswer }: TaskProps<GapTask>) {
  return (
    <Stage>
      <Text variant="question" className="text-center wrap-break-word">
        {script(task.before)}____{script(task.after)}
      </Text>
      <Meaning text={task.translation} />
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
    </Stage>
  );
}

/** A field for what the Learner writes, under its question. «Проверить» or Enter sends it. */
export function Typed({
  children,
  note,
  sent,
  verdict,
  onAnswer,
  hint,
  help,
  speaking,
}: Pick<TaskProps, "sent" | "verdict" | "onAnswer" | "hint" | "help"> & {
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
  return (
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
      <Stage>
        {children}
        {said && heard && <Heard text={heard} />}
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
        {!said && (
          <div className="flex flex-col gap-2">
            <Input
              variant="answer"
              // An answer that nothing checked is not struck through as a wrong one.
              className={
                verdict && !verdict.correct && !verdict.reason ? "line-through" : undefined
              }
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
        )}
      </Stage>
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
    </form>
  );
}

export function Reply({
  task,
  script,
  speaking,
  ...props
}: TaskProps<ReplyTask> & { speaking: Speaking }) {
  return (
    <Typed {...props} speaking={task.noRecording ? undefined : speaking}>
      <Text variant="question" className="text-center wrap-break-word">
        {script(task.question)}
      </Text>
    </Typed>
  );
}

export function Write({ task, ...props }: TaskProps<WriteTask>) {
  return (
    <Typed {...props}>
      <Text variant="question" className="text-center wrap-break-word">
        {task.translation}
      </Text>
    </Typed>
  );
}
