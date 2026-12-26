// One task of a session and the check of its answer. «Выбор перевода», «Найди пары», «Верно или нет»
// and «Выберите картинку» are here, the tasks where the Learner builds or writes the word and
// «Ответьте собеседнику» are in BuildTasks.tsx, «Переведите вслух» is in SpeakTask.tsx and the tasks
// about rules are in RuleTasks.tsx. Voice.tsx records for the two tasks that the Learner can say.
import { useState } from "react";
import { Banner } from "@/components/kit/banner.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Text } from "@/components/ui/text.tsx";
import { cn } from "@/lib/utils.ts";
import type {
  AnswerVerdict,
  ChoiceTask,
  PairsTask,
  PictureTask,
  TrueFalseTask,
  WorkoutTask,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { Gap, Letters, Reply, Sentence, Write } from "./BuildTasks.tsx";
import { type Pairing, type Side, tapPair } from "./pairs.ts";
import { addsWord, Change, Corrected, FindError, Form, Sort } from "./RuleTasks.tsx";
import { Speak } from "./SpeakTask.tsx";
import {
  Actions,
  type Answer,
  noticeClass,
  Notes,
  Option,
  Stage,
  type TaskProps,
  whenBack,
} from "./task.tsx";
import type { Speaking } from "./Voice.tsx";

const INSTRUCTIONS: Record<WorkoutTask["kind"], string> = {
  choice: "Выберите перевод",
  pairs: "Найдите пары",
  trueFalse: "Верно или нет?",
  picture: "Выберите картинку",
  letters: "Соберите слово из букв",
  gap: "Вставьте слово",
  sentence: "Соберите предложение",
  write: "Напишите слово",
  form: "Впишите форму",
  sort: "Разложите по группам",
  error: "Нажмите на слово с ошибкой",
  change: "Измените предложение",
  reply: "Ответьте собеседнику",
  speak: "Переведите вслух",
};

function Choice({ task, sent, verdict, script, onAnswer }: TaskProps<ChoiceTask>) {
  const right = verdict?.rightAnswers[0]?.translation;
  return (
    <Stage>
      <Text variant="question" className="text-center wrap-break-word">
        {script(task.word)}
      </Text>
      {/* Two answers in a row, in the middle. */}
      <div className="flex flex-col gap-3">
        {[0, 2].map((from) => (
          <div key={from} className="flex flex-wrap justify-center gap-3">
            {task.options.slice(from, from + 2).map((option) => (
              <Option
                key={option}
                label={option}
                chosen={option === sent?.choice}
                right={option === right}
                locked={sent !== undefined}
                verdict={verdict}
                onPick={() => onAnswer({ choice: option })}
              />
            ))}
          </div>
        ))}
      </div>
    </Stage>
  );
}

function Picture({ task, sent, verdict, script, onAnswer, onBroken }: TaskProps<PictureTask>) {
  return (
    <Stage>
      <Text variant="question" className="text-center wrap-break-word">
        {script(task.word)}
      </Text>
      {/* Two pictures in a row. */}
      <div className="mx-auto grid w-full max-w-sm grid-cols-2 gap-3">
        {task.pictures.map(({ id, url }, i) => (
          <Option
            key={id}
            // The name says nothing about what the picture shows.
            label={`Вариант ${i + 1}`}
            picture={
              <span className="block w-full rounded-xl bg-picture-card p-2">
                <img
                  src={url}
                  alt=""
                  className="block aspect-square w-full object-contain"
                  onError={onBroken}
                />
              </span>
            }
            chosen={sent?.choice === id}
            right={verdict?.rightAnswers[0]?.picture === id}
            locked={sent !== undefined}
            verdict={verdict}
            onPick={() => onAnswer({ choice: id })}
          />
        ))}
      </div>
    </Stage>
  );
}

function TrueFalse({ task, sent, verdict, script, onAnswer }: TaskProps<TrueFalseTask>) {
  return (
    <Stage>
      <Text variant="question" className="text-center wrap-break-word">
        {script(task.word)} = {task.translation}
      </Text>
      <div className="flex flex-wrap justify-center gap-3">
        {[true, false].map((isTrue) => (
          <Option
            key={String(isTrue)}
            label={isTrue ? "Верно" : "Неверно"}
            chosen={sent?.isTrue === isTrue}
            locked={sent !== undefined}
            verdict={verdict}
            onPick={() => onAnswer({ isTrue })}
          />
        ))}
      </div>
    </Stage>
  );
}

function Pairs({ task, sent, verdict, script, onAnswer }: TaskProps<PairsTask>) {
  const [{ pairs, picked }, setPairing] = useState<Pairing>({ pairs: {} });

  const tap = (side: Side, index: number) => {
    if (sent) return;
    const next = tapPair({ pairs, picked }, side, index);
    setPairing(next);
    // The last pair is the answer: the translation of each word, in the order of the words.
    if (Object.keys(next.pairs).length === task.words.length)
      onAnswer({ pairs: task.words.map((_, word) => task.translations[next.pairs[word]!]!) });
  };

  const option = (side: Side, index: number, text: string) => {
    const word =
      side === "word"
        ? index in pairs
          ? index
          : undefined
        : task.words.findIndex((_, i) => pairs[i] === index);
    const paired = word !== undefined && word >= 0;
    const chosen = paired || (picked?.side === side && picked.index === index);
    const right = paired && sent?.pairs?.[word] === verdict?.rightAnswers[word]?.translation;
    return (
      <Button
        type="button"
        size="choice"
        // A shown answer checks no pair.
        variant={
          !chosen ? "secondary" : sent?.pairs && verdict && !right ? "destructive" : "default"
        }
        aria-pressed={chosen}
        aria-disabled={sent !== undefined}
        onClick={() => tap(side, index)}
      >
        <span className="min-w-0">{text}</span>
        {/* The same number on a word and on a translation shows the pair. */}
        {paired && <Badge variant="secondary">{word + 1}</Badge>}
      </Button>
    );
  };

  return (
    <Stage>
      <div className="flex flex-col gap-3">
        {task.words.map((word, i) => (
          <div key={word} className="flex justify-center gap-3">
            {option("word", i, script(word))}
            {option("translation", i, task.translations[i]!)}
          </div>
        ))}
      </div>
    </Stage>
  );
}

export function TaskView({
  mark,
  speaking,
  ...props
}: TaskProps & {
  /** «Уже знаю» of a task about one word, or its mark «Знаю». */
  mark?: React.ReactNode;
  speaking: Speaking;
}) {
  const { task } = props;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <Text as="h1" variant="muted" className="font-normal">
          {INSTRUCTIONS[task.kind]}
        </Text>
        {mark}
      </div>
      {task.kind === "choice" && <Choice {...props} task={task} />}
      {task.kind === "trueFalse" && <TrueFalse {...props} task={task} />}
      {task.kind === "pairs" && <Pairs {...props} task={task} />}
      {task.kind === "picture" && <Picture {...props} task={task} />}
      {task.kind === "letters" && <Letters {...props} task={task} />}
      {task.kind === "gap" && <Gap {...props} task={task} />}
      {task.kind === "sentence" && <Sentence {...props} task={task} />}
      {task.kind === "write" && <Write {...props} task={task} />}
      {task.kind === "form" && <Form {...props} task={task} />}
      {task.kind === "sort" && <Sort {...props} task={task} />}
      {task.kind === "error" && <FindError {...props} task={task} />}
      {task.kind === "change" && <Change {...props} task={task} />}
      {task.kind === "reply" && <Reply {...props} task={task} speaking={speaking} />}
      {task.kind === "speak" && <Speak {...props} task={task} speaking={speaking} />}
      {/* The other tasks put these rows beside their «Проверить». */}
      {["choice", "trueFalse", "pairs", "picture", "gap", "sort", "error"].includes(task.kind) &&
        !props.sent && <Actions hint={props.hint} help={props.help} />}
    </>
  );
}

/**
 * The sentences under the judgement of a reply or a translation. A right answer with a slip: the
 * sentence of the Learner in its right form, the changed words marked, and why. One with no slip:
 * another way to say it, if the Learner did not say that one. Else `sentence` under `label`.
 */
function Sentences({
  verdict,
  script,
  label,
  sentence,
}: {
  verdict: AnswerVerdict;
  script: (text: string) => string;
  label: string;
  /** The sample reply or the phrase of the lesson. */
  sentence: string;
}) {
  if (verdict.correction)
    return (
      <>
        <div>Чуть точнее:</div>
        <div>
          <b>
            {verdict.correction.map((part, i) => (
              <span key={`${i}-${part.text}`} className={cn(part.changed && "text-changed")}>
                {script(part.text)}
              </span>
            ))}
          </b>
        </div>
        {verdict.note && <div>{verdict.note}</div>}
      </>
    );
  if (verdict.sameAsAnswer) return null;
  return (
    <>
      <div>{verdict.correct ? "Можно и так:" : label}</div>
      <div>
        <b>{script(sentence)}</b>
      </div>
    </>
  );
}

/**
 * The judgement of a reply: whether it fits the question, then the sentences of `Sentences`.
 * «Показать ответ» gives the sample reply only, as there was no reply to judge.
 */
function ReplyVerdict({
  verdict,
  script,
  shown,
  known,
}: {
  verdict: AnswerVerdict;
  script: (text: string) => string;
  /** The Learner pressed «Показать ответ». */
  shown: boolean;
  /** The word of the question is marked «Знаю»: it does not come back. */
  known?: boolean;
}) {
  return (
    <Banner
      tone={verdict.correct ? "right" : "wrong"}
      className={noticeClass}
      title={verdict.correct ? "Ответ подходит" : !shown && "Ответ не подходит"}
    >
      <Sentences
        verdict={verdict}
        script={script}
        label="Образец ответа"
        sentence={verdict.sample!}
      />
      {!known && (
        <div className="mt-2">
          {verdict.correct
            ? verdict.days !== undefined && `Слово вернётся ${whenBack(verdict.days)}.`
            : `Слово вернётся${verdict.again ? " в конце тренировки и завтра." : " завтра."}`}
        </div>
      )}
    </Banner>
  );
}

/**
 * The judgement of a translation said aloud: whether it fits, the sentences of `Sentences`, then
 * what was wrong. «Показать ответ» gives the phrase of the lesson only. No word comes back after it.
 */
function TranslationVerdict({
  verdict,
  script,
  shown,
}: {
  verdict: AnswerVerdict;
  script: (text: string) => string;
  /** The Learner pressed «Показать ответ». */
  shown: boolean;
}) {
  return (
    <Banner
      tone={verdict.correct ? "right" : "wrong"}
      className={noticeClass}
      title={verdict.correct ? "Ответ подходит" : !shown && "Ответ не подходит"}
    >
      <Sentences
        verdict={verdict}
        script={script}
        label="Фраза из урока"
        sentence={verdict.rightAnswers[0]!.word}
      />
      {verdict.explanation && (
        <div className="mt-2">
          <Notes lines={verdict.explanation} script={script} />
        </div>
      )}
    </Banner>
  );
}

/**
 * Whether the answer is right and when the words or the rule come back; after a wrong one, the right
 * answer and why. For an answer that nothing could check, the reason only.
 */
export function Verdict({
  verdict,
  script,
  task,
  sent,
  known,
}: {
  verdict: AnswerVerdict;
  script: (text: string) => string;
  /** The task of the verdict: «Найди ошибку» marks the corrected letters of its sentence. */
  task?: WorkoutTask;
  /** The answer of the verdict. */
  sent?: Answer;
  /** The word of the task is marked «Знаю»: it does not come back. */
  known?: boolean;
}) {
  const one = verdict.rightAnswers.length === 1;
  const { rule } = verdict;
  if (verdict.reason) return <Banner tone="hint" className={noticeClass} title={verdict.reason} />;
  const shown = Boolean(sent?.showAnswer);
  if (task?.kind === "speak")
    return <TranslationVerdict verdict={verdict} script={script} shown={shown} />;
  if (verdict.sample !== undefined)
    return <ReplyVerdict verdict={verdict} script={script} shown={shown} known={known} />;
  if (verdict.correct)
    return (
      <Banner tone="right" className={noticeClass} title="Верно, запомнили">
        {/* The answer was a part of the sentence: here is the whole one. */}
        {verdict.part && (
          <div>
            Целиком: {script(verdict.rightAnswers[0]!.word)} —{" "}
            {verdict.rightAnswers[0]!.translation}
          </div>
        )}
        {/* The sentence of the task lacks a word: here it is with the word. */}
        {task?.kind === "error" && addsWord(task.words, verdict.rightAnswers[0]!.word) && (
          <div>
            Целиком:{" "}
            <Corrected words={task.words} right={verdict.rightAnswers[0]!.word} script={script} /> —{" "}
            {verdict.rightAnswers[0]!.translation}
          </div>
        )}
        {!known &&
          verdict.days !== undefined &&
          `${rule ? "Правило вернётся" : one ? "Слово вернётся" : "Слова вернутся"} ${whenBack(verdict.days)}.`}
      </Banner>
    );
  // «Разложи по группам» gives each word its group, a name in the learned language.
  const lines = verdict.rightAnswers.map((r) =>
    task?.kind === "error" ? (
      <>
        <Corrected words={task.words} right={r.word} script={script} /> — {r.translation}
      </>
    ) : (
      `${script(r.word)} — ${rule && !one ? script(r.translation) : r.translation}`
    ),
  );
  return (
    <Banner
      tone="wrong"
      className={noticeClass}
      title={one ? <>Правильно: {lines[0]}</> : "Правильно:"}
    >
      {!one && lines.map((line, i) => <div key={verdict.rightAnswers[i]!.word}>{line}</div>)}
      <div className="mt-2">
        <Notes lines={verdict.explanation ?? []} script={script} />
        {!known && (
          <>
            {rule ? "Правило вернётся" : one ? "Слово вернётся" : "Слова с ошибкой вернутся"}
            {verdict.again ? " в конце тренировки и завтра." : " завтра."}
          </>
        )}
      </div>
    </Banner>
  );
}
