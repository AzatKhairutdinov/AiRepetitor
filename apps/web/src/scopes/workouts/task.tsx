// What every task of a session shares: its answer, its props, the room of its question and the button
// of one of its answers.
import type * as React from "react";
import { Button } from "@/components/ui/button.tsx";
import type {
  AnswerRequest,
  AnswerVerdict,
  WorkoutTask,
} from "../../../../../libs/contract/src/client/api.schemas.ts";

export type Answer = Pick<AnswerRequest, "choice" | "pairs" | "isTrue" | "text">;

export interface TaskProps<T extends WorkoutTask = WorkoutTask> {
  task: T;
  /** The answer of the Learner, on its way or checked. */
  sent?: Answer;
  verdict?: AnswerVerdict;
  /** Shows a text of the learned language in the chosen script. */
  script: (text: string) => string;
  onAnswer: (answer: Answer) => void;
}

/** The look of what the Learner chose, before and after the check. */
export const chosenClass = (verdict?: AnswerVerdict) =>
  verdict && !verdict.correct ? "destructive" : "default";

/** The room of a question with its answers, in the middle of the card. The action stands under it. */
export function Stage({ children }: { children: React.ReactNode }) {
  return <div className="flex min-h-48 flex-col justify-center gap-5 py-2">{children}</div>;
}

/** One of the answers of a task. A tap gives the answer at once. */
export function Option({
  label,
  chosen,
  right,
  locked,
  verdict,
  onPick,
}: {
  label: string;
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
      size="choice"
      variant={right ? "default" : chosen ? chosenClass(verdict) : "secondary"}
      aria-pressed={chosen}
      aria-disabled={locked}
      onClick={() => {
        if (!locked) onPick();
      }}
    >
      {/* A long word without a space breaks only in a box that may shrink. */}
      <span className="min-w-0">{label}</span>
    </Button>
  );
}
