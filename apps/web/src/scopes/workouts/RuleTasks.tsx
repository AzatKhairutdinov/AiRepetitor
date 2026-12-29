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
import { Typed } from "./BuildTasks.tsx";
import { judged, type KindProps, Marked, noticeClass, Question } from "./task.tsx";

export function Form({ task, script, ...props }: KindProps<FormTask>) {
  return (
    <Typed {...props} penScript={script}>
      <Question>{script(task.cue)}</Question>
    </Typed>
  );
}

/** The sentence, what to change in it, and a field for the new sentence. */
export function Change({ task, script, ...props }: KindProps<ChangeTask>) {
  return (
    <Typed {...props} penScript={script} note="Всё предложение или только изменённое">
      <div className="flex flex-col gap-2">
        <Question>{script(task.sentence)}</Question>
        <Badge variant="marker" className="self-start">
          {task.change}
        </Badge>
      </div>
    </Typed>
  );
}

/** One word at a time goes into a group by a tap on the group. The last word sends the answer. */
export function Sort({ task, sent, verdict, script, onAnswer, sheets }: KindProps<SortTask>) {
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

  /** A placed word, marked once the check knows its group. */
  const placed = (word: string, i: number) => {
    const right =
      judged(verdict) === undefined || !sent?.groups
        ? undefined
        : given[i] === verdict!.rightAnswers[i]?.translation;
    return right === undefined ? script(word) : <Marked right={right}>{script(word)}</Marked>;
  };

  return sheets(
    current !== undefined && !locked && (
      // A long word breaks, so it keeps to its sheet on a phone.
      <Badge variant="marker" className="wrap-anywhere">
        {script(current)}
      </Badge>
    ),
    <>
      {/* The groups stand side by side, all as high as the fullest one. */}
      <div className="flex items-stretch gap-2">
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
                given[i] !== group ? null : <span key={word}>{placed(word, i)}</span>,
              )}
            </span>
          </Button>
        ))}
      </div>
    </>,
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
export function FindError(props: KindProps<FindErrorTask>) {
  const { task, sent, verdict, script, onAnswer, sheets } = props;
  return sheets(
    null,
    <>
      <div className="flex flex-wrap gap-2">
        {task.words.map((word, i) => {
          const chosen = sent?.wrongWord === i;
          // The word the Learner calls wrong: under the marker once the check agrees.
          const right = chosen ? judged(verdict) : undefined;
          return (
            <Button
              // A sentence can have a word twice, and its words never change their order.
              key={`${i}-${word}`}
              type="button"
              size="choice"
              variant={
                right ? "marker" : chosen && right === undefined ? "destructive" : "secondary"
              }
              aria-pressed={chosen}
              aria-disabled={sent !== undefined}
              onClick={() => {
                if (!sent) onAnswer({ wrongWord: i });
              }}
            >
              <span className="min-w-0">
                {right === false ? <Marked right={false}>{script(word)}</Marked> : script(word)}
              </span>
            </Button>
          );
        })}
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
    </>,
  );
}
