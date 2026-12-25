// What every task of a session shares: its answer, its props, the room of its question, the button
// of one of its answers, the row of its actions and the lines of a hint.
import type * as React from "react";
import { useState } from "react";
import { Button } from "@/components/ui/button.tsx";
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

/** The box of a hint and of a verdict, so that their headings have one size. */
export const noticeClass = "px-5 py-4 text-lg wrap-break-word";

/** The look of what the Learner chose, before and after the check. */
export const chosenClass = (verdict?: AnswerVerdict) =>
  verdict && !verdict.correct ? "destructive" : "default";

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
      <div className="flex flex-wrap items-center justify-between gap-3">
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

/** The room of a question with its answers, in the middle of the card. The action stands under it. */
export function Stage({ children }: { children: React.ReactNode }) {
  return <div className="flex min-h-48 flex-col justify-center gap-5 py-2">{children}</div>;
}

/** One of the answers of a task. A tap gives the answer at once. */
export function Option({
  label,
  picture,
  chosen,
  right,
  locked,
  verdict,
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
  onPick: () => void;
}) {
  return (
    <Button
      type="button"
      size={picture ? "picture" : "choice"}
      variant={right ? "default" : chosen ? chosenClass(verdict) : "secondary"}
      aria-label={picture ? label : undefined}
      aria-pressed={chosen}
      aria-disabled={locked}
      onClick={() => {
        if (!locked) onPick();
      }}
    >
      {/* A long word without a space breaks only in a box that may shrink. */}
      {picture ?? <span className="min-w-0">{label}</span>}
    </Button>
  );
}
