// The tasks about a rule of «Учебник»: «Впиши форму», «Разложи по группам» and «Найди ошибку».
import { useState } from "react";
import { Banner } from "@/components/kit/banner.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import type {
  FindErrorTask,
  FormTask,
  SortTask,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { Meaning, Typed } from "./BuildTasks.tsx";
import { noticeClass, Stage, type TaskProps } from "./task.tsx";

export function Form({ task, script, ...props }: TaskProps<FormTask>) {
  return (
    <Typed {...props}>
      <Meaning text={script(task.cue)} />
    </Typed>
  );
}

/**
 * One word at a time goes into a group by a tap on the group; a tap on a placed word takes it back.
 * The last word sends the answer.
 */
export function Sort({ task, sent, verdict, script, onAnswer }: TaskProps<SortTask>) {
  // The group of each word, in the order of the words.
  const [given, setGiven] = useState<(string | undefined)[]>([]);
  const locked = sent !== undefined;
  const current = task.words.findIndex((_, i) => given[i] === undefined);

  const place = (word: number, group: string | undefined) => {
    if (locked || word < 0) return;
    const next = task.words.map((_, i) => (i === word ? group : given[i]));
    setGiven(next);
    if (next.every((g) => g !== undefined)) onAnswer({ groups: next });
  };

  return (
    <Stage>
      {current >= 0 && !locked && (
        <div className="flex justify-center">
          <Badge variant="marker">{script(task.words[current]!)}</Badge>
        </div>
      )}
      <div className="flex flex-wrap items-start justify-center gap-3">
        {task.groups.map((group) => (
          <div
            key={group}
            role="group"
            aria-label={script(group)}
            className="flex min-w-0 flex-1 basis-32 flex-col gap-2"
          >
            <Button
              type="button"
              size="choice"
              variant="tint"
              aria-disabled={locked}
              onClick={() => place(current, group)}
            >
              <span className="min-w-0">{script(group)}</span>
            </Button>
            {task.words.map((word, i) =>
              given[i] !== group ? null : (
                <Button
                  key={word}
                  type="button"
                  size="choice"
                  variant={
                    verdict && sent?.groups && group !== verdict.rightAnswers[i]?.translation
                      ? "destructive"
                      : "secondary"
                  }
                  aria-disabled={locked}
                  onClick={() => place(i, undefined)}
                >
                  <span className="min-w-0">{script(word)}</span>
                </Button>
              ),
            )}
          </div>
        ))}
      </div>
    </Stage>
  );
}

/** A tap on the wrong word of a sentence gives the answer at once. */
export function FindError({ task, sent, verdict, script, onAnswer }: TaskProps<FindErrorTask>) {
  return (
    <Stage>
      <div className="flex flex-wrap justify-center gap-2">
        {task.words.map((word, i) => (
          <Button
            // A sentence can have a word twice, and its words never change their order.
            key={`${i}-${word}`}
            type="button"
            size="choice"
            // The word the Learner calls wrong.
            variant={sent?.wrongWord === i ? "destructive" : "secondary"}
            aria-pressed={sent?.wrongWord === i}
            aria-disabled={sent !== undefined}
            onClick={() => {
              if (!sent) onAnswer({ wrongWord: i });
            }}
          >
            <span className="min-w-0">{script(word)}</span>
          </Button>
        ))}
      </div>
      {/* After a wrong answer the verdict shows the right sentence. */}
      {verdict?.correct && (
        <Banner className={noticeClass} title={script(verdict.rightAnswers[0]!.word)}>
          {verdict.rightAnswers[0]!.translation}
        </Banner>
      )}
    </Stage>
  );
}
