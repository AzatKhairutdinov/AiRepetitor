// The tasks where the Learner builds or writes the word: «Слово из букв», «Пропуск в предложении»,
// «Собери предложение» and «Напиши слово»; and «Ответьте собеседнику», where the Learner writes or
// says a reply. «Впиши форму» and «Измени предложение» of RuleTasks.tsx use the same field.
import { Fragment, useLayoutEffect, useRef, useState } from "react";
import { Cell, CellRow } from "@/components/kit/cell-row.tsx";
import { PenRows, PenStrike, PenWrite, Struck } from "@/components/kit/drawn.tsx";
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
import { Actions, judged, type KindProps, Marked, Option, Question } from "./task.tsx";
import { Heard, Quiet, type Speaking, Voice } from "./Voice.tsx";

/** The sizes that the blue right word takes, one after another, until its longest word fits. */
const smallerClasses = ["text-2xl", "text-xl", "text-lg", "text-base", "text-sm", "text-xs"];

/**
 * The right word that the pen writes over a wrong one built from letters. A line breaks only between
 * its words. When the longest word does not fit the line, the letters get smaller.
 */
function RightWord({ children }: { children: string }) {
  const line = useRef<HTMLParagraphElement>(null);

  useLayoutEffect(() => {
    const box = line.current!;
    const pen = box.querySelector<HTMLElement>('[data-slot="pen-write"]')!;
    const words = [...pen.querySelectorAll("span")];
    const fit = () => {
      pen.classList.remove(...smallerClasses);
      for (const size of smallerClasses) {
        if (words.every((word) => word.offsetWidth <= box.clientWidth)) return;
        pen.classList.remove(...smallerClasses);
        pen.classList.add(size);
      }
    };
    fit();
    // The words change their width when their font arrives, and the line with the window.
    void document.fonts.ready.then(fit);
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [children]);

  return (
    <Text ref={line} variant="question">
      <PenWrite>
        {children.split(" ").map((word, place) => (
          <Fragment key={place}>
            {place > 0 && " "}
            <span className="whitespace-nowrap">{word}</span>
          </Fragment>
        ))}
      </PenWrite>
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
  const right = judged(verdict);
  // The pen corrects the answer that the Learner checked, not the one that was shown.
  const fix = right === false && sent?.text !== undefined;
  // A letter has the look of its cell; a chosen word stays blue until it is under the marker.
  const look = letters ? "ghost" : right ? "marker" : right === false ? "secondary" : "default";

  const block = (index: number) => {
    const button = (
      <Button
        type="button"
        size={letters ? "cell" : "choice"}
        variant={look}
        aria-disabled={locked}
        onClick={() => {
          if (!locked) setChosen(chosen.filter((i) => i !== index));
        }}
      >
        <span className="min-w-0">{script(blocks[index]!)}</span>
      </Button>
    );
    // The pen draws one line over all of them; a shown answer crosses out each one.
    const marked =
      right === false && !fix ? (
        <Struck className={letters ? "flex size-full" : "inline-flex"}>{button}</Struck>
      ) : (
        button
      );
    return letters ? (
      <Cell key={index} marked={right}>
        {marked}
      </Cell>
    ) : (
      <span key={index} className="inline-flex min-w-0">
        {marked}
      </span>
    );
  };

  return sheets(
    <Question>{translation}</Question>,
    <>
      {fix &&
        (letters ? (
          <RightWord>{script(verdict!.rightAnswers[0]!.word)}</RightWord>
        ) : (
          <Text variant="question" className="wrap-break-word">
            <PenWrite>{script(verdict!.rightAnswers[0]!.word)}</PenWrite>
          </Text>
        ))}
      {letters ? (
        <CellRow role="group" aria-label="Ваш ответ">
          {fix ? <PenRows cells>{chosen.map(block)}</PenRows> : chosen.map(block)}
          {blocks.slice(chosen.length).map((letter, place) => (
            <Cell key={`${chosen.length + place}-${letter}`} aria-hidden="true" />
          ))}
        </CellRow>
      ) : (
        <div role="group" aria-label="Ваш ответ" className="flex min-h-12 flex-wrap gap-2">
          {fix ? <PenRows className="gap-2">{chosen.map(block)}</PenRows> : chosen.map(block)}
        </div>
      )}
      <div role="group" aria-label="Из чего собрать" className="flex flex-wrap gap-2">
        {blocks.map((text, index) =>
          !letters && chosen.includes(index) ? null : (
            <Button
              // Two blocks can have the same text, and the blocks never change their order.
              key={`${index}-${text}`}
              type="button"
              size={letters ? "letter" : "choice"}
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
    <div className="flex flex-col gap-2">
      {task.options.map((option) => (
        <Option
          key={option}
          label={script(option)}
          chosen={option === sent?.choice}
          right={option === verdict?.rightAnswers[0]?.word}
          locked={sent !== undefined}
          verdict={verdict}
          rewrite={verdict?.rightAnswers[0] && script(verdict.rightAnswers[0].word)}
          onPick={() => onAnswer({ choice: option })}
        />
      ))}
    </div>,
  );
}

/**
 * A wrong typed answer under the red pen, with the whole right one in blue over it. The pen crosses
 * out `wrong` when the check named these words, else the whole answer.
 */
function PenAnswer({ text, wrong, right }: { text: string; wrong?: string; right: string }) {
  const crossed = wrong ?? text;
  const at = text.indexOf(crossed);
  return (
    <Text variant="question" className="text-center wrap-break-word">
      <PenWrite>{right}</PenWrite>
      <span className="block">
        {text.slice(0, at)}
        <PenStrike>{crossed}</PenStrike>
        {text.slice(at + crossed.length)}
      </span>
    </Text>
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
  penScript,
}: Pick<KindProps, "sent" | "verdict" | "onAnswer" | "hint" | "help" | "sheets"> & {
  /** The question. */
  children: React.ReactNode;
  /** A quiet line under the field: what to write. It goes away with the answer. */
  note?: string;
  /** The voice of a task that the Learner can also say. */
  speaking?: Speaking;
  /**
   * Given, the red pen corrects a wrong typed answer: it writes the right one, shown by this in the
   * chosen script.
   */
  penScript?: (text: string) => string;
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
            {!right && penScript ? (
              <PenAnswer
                text={sent.text}
                wrong={verdict!.wrongWords}
                right={penScript(verdict!.rightAnswers[0]!.word)}
              />
            ) : (
              <Text variant="question" className="text-center wrap-break-word">
                <Marked right={right}>{sent.text}</Marked>
              </Text>
            )}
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
    <Typed {...props} penScript={props.script}>
      <Question>{task.translation}</Question>
    </Typed>
  );
}
