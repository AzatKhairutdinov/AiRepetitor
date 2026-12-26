// The tasks about a rule of «Учебник»: «Впиши форму», «Разложи по группам», «Найди ошибку» and
// «Измени предложение».
import { useId, useState } from "react";
import { Banner } from "@/components/kit/banner.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import type {
  ChangeTask,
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

/** The sentence, what to change in it, and a field for the new sentence. */
export function Change({ task, script, ...props }: TaskProps<ChangeTask>) {
  return (
    <Typed {...props} note="Всё предложение или только изменённое">
      <Meaning text={script(task.sentence)} />
      <div className="flex justify-center">
        <Badge variant="marker">{task.change}</Badge>
      </div>
    </Typed>
  );
}

/** One word at a time goes into a group by a tap on the group. The last word sends the answer. */
export function Sort({ task, sent, verdict, script, onAnswer }: TaskProps<SortTask>) {
  const id = useId();
  // The group of each placed word. The words are placed in their order.
  const [given, setGiven] = useState<string[]>([]);
  const locked = sent !== undefined;
  const current = task.words[given.length];

  const place = (group: string) => {
    if (locked || current === undefined) return;
    const next = [...given, group];
    setGiven(next);
    if (next.length === task.words.length) onAnswer({ groups: next });
  };

  return (
    <Stage>
      {current !== undefined && !locked && (
        <div className="flex justify-center">
          <Badge variant="marker">{script(current)}</Badge>
        </div>
      )}
      {/* The groups stand side by side, all as high as the fullest one. */}
      <div className="flex items-stretch justify-center gap-3">
        {task.groups.map((group, g) => (
          <Button
            key={group}
            type="button"
            size="panel"
            variant="secondary"
            className="max-w-48 flex-1 basis-0"
            // The name is that of the group; its words describe it.
            aria-label={script(group)}
            aria-describedby={`${id}-${g}`}
            aria-disabled={locked}
            onClick={() => place(group)}
          >
            <span className="font-bold">{script(group)}</span>
            <span id={`${id}-${g}`} className="flex flex-col">
              {task.words.map((word, i) =>
                given[i] !== group ? null : (
                  <span
                    key={word}
                    className={
                      verdict && sent?.groups && group !== verdict.rightAnswers[i]?.translation
                        ? "text-destructive"
                        : undefined
                    }
                  >
                    {script(word)}
                  </span>
                ),
              )}
            </span>
          </Button>
        ))}
      </div>
    </Stage>
  );
}

/** The punctuation around a word of a sentence, which is no part of the word. */
const AROUND = /^[¿¡«»"“”„().…,;:!?—–-]+|[¿¡«»"“”„().…,;:!?—–-]+$/gu;

const comparable = (word: string) => word.normalize("NFC").toLowerCase().replaceAll("’", "'");

/** Whether the right sentence has a word that the sentence with the mistake lacks. */
export const addsWord = (words: readonly string[], right: string) =>
  right.split(/\s+/).filter((part) => part.replace(AROUND, "").trim()).length > words.length;

/**
 * The right sentence in three parts: what stands before the corrected letters, those letters and the
 * rest. `words` are the words of the sentence with the mistake. A word that only lost letters is
 * marked whole, and so is an added word.
 */
function correction(words: readonly string[], right: string): [string, string, string] {
  const sentence = right.normalize("NFC");
  const added = addsWord(words, sentence);
  let at = 0;
  let place = 0;
  // The words and the spaces between them.
  for (const part of sentence.split(/(\s+)/)) {
    const word = part.replace(AROUND, "");
    if (word.trim()) {
      const given = comparable(words[place++] ?? "");
      const good = comparable(word);
      if (given !== good) {
        const shorter = Math.min(given.length, good.length);
        let start = 0;
        while (start < shorter && given[start] === good[start]) start++;
        let end = 0;
        while (end < shorter - start && given.at(-1 - end) === good.at(-1 - end)) end++;
        if (added || start + end >= good.length) start = end = 0;
        const first = at + part.indexOf(word);
        const [from, to] = [first + start, first + word.length - end];
        return [sentence.slice(0, from), sentence.slice(from, to), sentence.slice(to)];
      }
    }
    at += part.length;
  }
  return [sentence, "", ""];
}

/** The right sentence of «Найди ошибку», the letters that changed in red. */
export function Corrected({
  words,
  right,
  script,
}: {
  words: readonly string[];
  right: string;
  script: (text: string) => string;
}) {
  const [before, changed, after] = correction(words.map(script), script(right));
  return (
    <>
      {before}
      <span className="text-changed">{changed}</span>
      {after}
    </>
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
      {/* The verdict shows the right sentence after a wrong answer, and after each answer to a
          sentence with a missing word. */}
      {verdict?.correct && !addsWord(task.words, verdict.rightAnswers[0]!.word) && (
        <Banner
          className={noticeClass}
          title={
            <Corrected words={task.words} right={verdict.rightAnswers[0]!.word} script={script} />
          }
        >
          {verdict.rightAnswers[0]!.translation}
        </Banner>
      )}
    </Stage>
  );
}
