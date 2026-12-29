// What every task of a session shares: its answer, its props, its question on the left sheet, the
// button of one of its answers, the marks of a checked one, the row of its actions and the lines of
// a hint.
import type * as React from "react";
import { useState } from "react";
import { CircledButton } from "@/components/kit/circled.tsx";
import { PenStrike, PenWrite, Struck } from "@/components/kit/drawn.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Text } from "@/components/ui/text.tsx";
import { cn } from "@/lib/utils.ts";
import { counted } from "@/shared/labels.ts";
import type {
  AnswerRequest,
  AnswerVerdict,
  Note,
  WorkoutTask,
} from "../../../../../libs/contract/src/client/api.schemas.ts";

export type Answer = Omit<AnswerRequest, "number" | "activeSeconds">;

export interface TaskProps<T extends WorkoutTask = WorkoutTask> {
  task: T;
  /** The answer of the Learner, on its way or checked. */
  sent?: Answer;
  verdict?: AnswerVerdict;
  /** Shows a text of the learned language in the chosen script. */
  script: (text: string) => string;
  onAnswer: (answer: Answer) => void;
  /** The open hint. */
  hint?: React.ReactNode;
  /** «Показать подсказку», then «Показать ответ»; a task with no hint has only the second one. */
  help?: React.ReactNode;
  /** A picture of the task did not load. */
  onBroken?: () => void;
}

/** A task on the two sheets: what it asks on the left one, its answers on the right one. */
export type Sheets = (question: React.ReactNode, answers: React.ReactNode) => React.ReactElement;

export type KindProps<T extends WorkoutTask = WorkoutTask> = TaskProps<T> & { sheets: Sheets };

/**
 * A large button with no border, under the text of a sheet: its text starts where that text does, and
 * its padding, the room of the tap, stands to the left of it.
 */
export const quietClass = "-ml-6.25 self-start";

/** The box of a hint and of a verdict, so that their headings have one size. */
export const noticeClass = "text-lg wrap-break-word";

/** Whether the check found the answer right. Nothing before the check, and when nothing could check. */
export const judged = (verdict?: AnswerVerdict) =>
  verdict && !verdict.reason ? verdict.correct : undefined;

/** An answer after its check: under the yellow marker, or struck through in red. */
export function Marked({ right, children }: { right: boolean; children: React.ReactNode }) {
  return right ? (
    <mark className="box-decoration-clone rounded-sm bg-marker px-1 text-inherit">{children}</mark>
  ) : (
    <Struck className="text-destructive">{children}</Struck>
  );
}

/** What the Learner answers to, in the large letters of the left sheet; a foreign one in blue. */
export function Question({
  foreign = false,
  children,
}: {
  foreign?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Text variant="question" className={cn("wrap-break-word", foreign && "text-primary")}>
      {children}
    </Text>
  );
}

/**
 * What stands under a task until it has an answer: the open hint, then the row with the help on the
 * left and the check, when the task has one, on the right.
 */
export function Actions({
  hint,
  help,
  children,
}: Pick<TaskProps, "hint" | "help"> & { children?: React.ReactNode }) {
  return (
    <>
      {hint}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {help}
        {children && <div className="ml-auto">{children}</div>}
      </div>
    </>
  );
}

/** The Russian of a line of a hint: closed until the Learner asks for it, then open. */
function Russian({ translation }: { translation: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      {open ? (
        translation
      ) : (
        <Button type="button" variant="link" size="sm" onClick={() => setOpen(true)}>
          Показать перевод
        </Button>
      )}
    </div>
  );
}

/** The lines of a hint or of an explanation, the foreign text of each in bold. */
export function Notes({ lines, script }: { lines: Note[]; script: (text: string) => string }) {
  return lines.map(({ text, target, translation }) => (
    <div key={`${text} ${target}`}>
      {text}
      {target && (
        <>
          {text && " "}
          <b>{script(target)}</b>
        </>
      )}
      {translation && <Russian translation={translation} />}
    </div>
  ));
}

/** The way from one right answer to the next, in the words of the Learner. */
const WHEN: Record<number, string> = {
  0: "сегодня",
  1: "завтра",
  3: "через 3 дня",
  7: "через неделю",
  14: "через 2 недели",
  30: "через месяц",
};

/** When a word comes back: «завтра», «через неделю». */
export const whenBack = (days: number) =>
  WHEN[days] ?? `через ${counted(days, "день", "дня", "дней")}`;

/** One of the answers of a task. A tap gives the answer at once. */
export function Option({
  label,
  picture,
  chosen,
  right: rightAnswer,
  locked,
  verdict,
  rewrite,
  onPick,
}: {
  label: string;
  /** Shown instead of the label, which then only names the answer. */
  picture?: React.ReactNode;
  chosen: boolean;
  /** The check said that this answer is the right one. */
  right?: boolean;
  /** The task has its answer. */
  locked: boolean;
  verdict: AnswerVerdict | undefined;
  /** The right answer that the red pen writes by this one when it is chosen and wrong. */
  rewrite?: string;
  onPick: () => void;
}) {
  const right = rightAnswer || (chosen && judged(verdict) === true);
  const wrong = chosen && judged(verdict) === false;
  const fix = wrong ? rewrite : undefined;
  const props = {
    type: "button",
    "aria-pressed": chosen,
    "aria-disabled": locked,
    onClick: () => {
      if (!locked) onPick();
    },
  } as const;
  if (picture)
    return (
      <CircledButton
        {...props}
        picture
        mark={right ? "right" : wrong ? "wrong" : "none"}
        aria-label={label}
      >
        {picture}
      </CircledButton>
    );
  return (
    // The marker lies behind the right answer: the `row` look takes it from `aria-current`. The text
    // starts on the line of the column; only the highlight reaches a little past it.
    <Button
      {...props}
      variant="row"
      size="row"
      className="-mx-2.25 w-auto px-2"
      aria-current={right || undefined}
    >
      {/* A long word without a space breaks only in a box that may shrink. */}
      <span
        className={cn(
          "min-w-0 text-lg",
          chosen && "font-bold",
          chosen && (right ? "text-brand-on-marker" : "text-primary"),
          // The right answer stands beside the crossed one, and under it when the row is full.
          fix && "flex flex-wrap items-baseline gap-x-3",
        )}
      >
        {fix ? (
          <>
            <PenStrike>{label}</PenStrike>
            <PenWrite>{fix}</PenWrite>
          </>
        ) : wrong ? (
          <Marked right={false}>{label}</Marked>
        ) : (
          label
        )}
      </span>
      {right && <span className="sr-only">, верный ответ</span>}
      {wrong && <span className="sr-only">, неверно</span>}
    </Button>
  );
}
