// A session of «Тренажёр»: one task at a time until the chosen time is over, then «Готово». A
// session of 60 minutes offers one break in the middle. «Уже знаю» marks the word of a task. A
// recording of «Переведите вслух» or of a reply goes to the server, which keeps the heard text for the
// check. The browser keeps the recording in memory only, to send it again when recognition fails.
import {
  useTrainerAnswerTask,
  useTrainerGetHint,
  useTrainerHearTask,
  useTrainerNextTask,
} from "@airepetitor/contract/react-query";
import { useRef, useState } from "react";
import { Link } from "react-router";
import { Banner } from "@/components/kit/banner.tsx";
import { Doodles } from "@/components/kit/doodles.tsx";
import { Spread, SpreadRow } from "@/components/kit/spread.tsx";
import { Toast } from "@/components/kit/toast.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Progress } from "@/components/ui/progress.tsx";
import { Text } from "@/components/ui/text.tsx";
import { ScriptToggle, useSerbianScript } from "@/shared/serbian/script.tsx";
import { blockDomId } from "@/shared/study/parts.tsx";
import { latinToCyrillic } from "@airepetitor/formats/serbian";
import { canRecord } from "@/shared/voice/recorder.ts";
import type {
  AnswerVerdict,
  LanguageCode,
  Note,
  Workout,
  WorkoutTask,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { useKnownMark } from "../textbook/index.ts";
import { breakDue, useSessionClock } from "./clock.ts";
import { Column } from "./column.tsx";
import { FAILED, Failure, NO_LINK, type Problem } from "./Failure.tsx";
import { ResultScreen } from "./ResultView.tsx";
import { type Answer, noticeClass, Notes, quietClass } from "./task.tsx";
import { TaskView, Verdict } from "./TaskView.tsx";
import type { Speaking } from "./Voice.tsx";

/** What became of the last recording of the task with this number. */
type Speech = { number: number; recording?: File } & Pick<
  Speaking,
  "heard" | "off" | "trouble" | "failed" | "last" | "typing"
>;

/** Sending a task request, a hint request or an answer twice does no harm, so a lost one is sent again. */
export const SEND_AGAIN = { mutation: { retry: 2, networkMode: "always" } } as const;

export function SessionScreen({
  profileId,
  language,
  workout,
  first,
  onAgain,
  onLeave,
}: {
  profileId: string;
  language: LanguageCode;
  workout: Workout;
  /** The task the session starts with. */
  first: WorkoutTask;
  onAgain: () => void;
  /** Back to the start screen. */
  onLeave: () => void;
}) {
  const [task, setTask] = useState(first);
  const [sent, setSent] = useState<Answer>();
  const [verdict, setVerdict] = useState<AnswerVerdict>();
  const [ended, setEnded] = useState(false);
  // The break of the session: it opens once, and stays until the next task arrives.
  const [rest, setRest] = useState<"ahead" | "open" | "over">("ahead");
  const [hint, setHint] = useState<{ number: number; lines: Note[] }>();
  const [speech, setSpeech] = useState<Speech>();
  // Why the session uses no more voice, said with the task that came after.
  const [voiceEnd, setVoiceEnd] = useState<string>();
  // Voice is off once the Learner or the device cannot use it, or the session gives no more: no more
  // tasks with voice.
  const [quiet, setQuiet] = useState(() => !canRecord());
  // Set when the server has to learn it with the next task, in the same tap too.
  const noVoice = useRef(false);
  const [problem, setProblem] = useState<Problem>();
  // Set once a picture did not load: the session then asks for no more picture tasks. `skipped` says
  // that the task of that picture had no answer, so it went and counts for nothing.
  const broken = useRef<{ skipped: boolean }>(undefined);
  // The number of the task on the screen while it has no answer.
  const unanswered = useRef<number | undefined>(first.number);
  const answered = useRef(false);
  const known = useKnownMark(profileId);
  const clock = useSessionClock();
  const answerTask = useTrainerAnswerTask(SEND_AGAIN);
  const nextTask = useTrainerNextTask(SEND_AGAIN);
  const getHint = useTrainerGetHint(SEND_AGAIN);
  const hearTask = useTrainerHearTask(SEND_AGAIN);
  // A late reply for an earlier task opens nothing.
  const lines = hint?.number === task.number ? hint.lines : undefined;
  const said = speech?.number === task.number ? speech : undefined;
  const [chosenScript, setScript] = useSerbianScript();
  const script = (text: string) =>
    language === "sr" && chosenScript === "cyrillic" ? latinToCyrillic(text) : text;
  const ids = { profileId, workoutId: workout.id };
  const wordId = "wordId" in task ? task.wordId : undefined;
  const isKnown = wordId !== undefined && known.marks[wordId] === true;
  // Marked before its answer: the task goes, so it takes no answer.
  const going = isKnown && sent === undefined;

  const fail = (status: number, reason: string | undefined, retry: () => void) =>
    setProblem(
      // The session is gone, e.g. with its language: a new try cannot bring it back.
      status === 404
        ? { reason: reason || FAILED, action: "Выбрать время", run: onLeave }
        : { reason: reason || FAILED, action: "Повторить", run: retry },
    );

  const goQuiet = () => {
    noVoice.current = true;
    setQuiet(true);
  };

  const next = async () => {
    setProblem(undefined);
    const retry = () => void next();
    try {
      const res = await nextTask.mutateAsync({
        ...ids,
        data: {
          activeSeconds: clock.read(),
          ...(broken.current && { skipPictures: true }),
          ...(noVoice.current && { noVoice: true }),
        },
      });
      if (res.status !== 200) return fail(res.status, res.data.message, retry);
      if (!res.data.task) return setEnded(true);
      unanswered.current = res.data.task.number;
      setTask(res.data.task);
      setSent(undefined);
      setVerdict(undefined);
      setVoiceEnd(res.data.voiceOff);
      // The break screen is on until here, so its time does not count.
      clock.resume();
      setRest((r) => (r === "open" ? "over" : r));
    } catch {
      setProblem({ reason: NO_LINK, action: "Повторить", run: retry });
    }
  };

  // «Дальше» after an answer, or «Продолжить» at the end of the break.
  const goOn = () => {
    if (rest === "ahead" && breakDue(workout.minutes, clock.read())) {
      clock.pause();
      return setRest("open");
    }
    void next();
  };

  const onBroken = () => {
    if (broken.current) return;
    // A picture of an answered task changes nothing on the screen.
    broken.current = { skipped: !sent };
    if (!sent) void next();
  };

  const answer = async (given: Answer) => {
    // Its task goes, so it takes no answer while the next one is on its way.
    if (going || (broken.current?.skipped && task.kind === "picture")) return;
    unanswered.current = undefined;
    setSent(given);
    setProblem(undefined);
    const retry = () => void answer(given);
    try {
      const res = await answerTask.mutateAsync({
        ...ids,
        data: { ...given, number: task.number, activeSeconds: clock.read() },
      });
      if (res.status === 200) {
        answered.current = true;
        return setVerdict(res.data);
      }
      // The session is at another task, e.g. it went on in a second window.
      if (res.status === 409) return await next();
      fail(res.status, res.data.message, retry);
    } catch {
      setProblem({ reason: NO_LINK, action: "Повторить", run: retry });
    }
  };

  const showHint = async () => {
    setProblem(undefined);
    const retry = () => void showHint();
    const { number } = task;
    try {
      const res = await getHint.mutateAsync({ ...ids, data: { number } });
      if (res.status === 200) return setHint({ number, lines: res.data.lines });
      if (res.status === 409) return await next();
      fail(res.status, res.data.message, retry);
    } catch {
      setProblem({ reason: NO_LINK, action: "Повторить", run: retry });
    }
  };

  const hear = async (recording: File) => {
    setProblem(undefined);
    const retry = () => void hear(recording);
    const { number } = task;
    // A recording sent again keeps its message, should this request be lost too.
    setSpeech((was) => ({ number, recording, failed: was?.failed, typing: was?.typing }));
    try {
      const res = await hearTask.mutateAsync({
        ...ids,
        data: { number: String(number), recording },
      });
      // The session went on while the app listened.
      if (unanswered.current !== number) return;
      if (res.status === 200) {
        const { text, again, retry: failed, voiceOff } = res.data;
        if (voiceOff) {
          goQuiet();
          return setSpeech({ number, off: voiceOff, typing: true });
        }
        if (failed) return setSpeech({ number, recording, failed, typing: true });
        return setSpeech((was) => ({
          number,
          heard: text,
          last: !again,
          typing: was?.typing || (!text && !again),
        }));
      }
      if (res.status === 409) {
        await next();
        // The same task again: voice is off on the server, e.g. from a second window.
        if (unanswered.current === number) goQuiet();
        return;
      }
      // The same recording would be refused again: the Learner says it once more.
      if (res.status === 400)
        return setSpeech((was) => ({ number, trouble: res.data.message, typing: was?.typing }));
      fail(res.status, res.data.message, retry);
    } catch {
      // A reply can be written while the app listens: then the lost recording is of no use.
      if (unanswered.current !== number) return;
      setProblem({ reason: NO_LINK, action: "Повторить", run: retry });
    }
  };

  const speaking: Speaking = {
    ...said,
    quiet,
    sending: hearTask.isPending,
    leaving: nextTask.isPending,
    onStart: () => setSpeech({ number: task.number, typing: said?.typing }),
    onRecorded: (recording) => void hear(recording),
    onRetry: () => {
      if (said?.recording) void hear(said.recording);
    },
    onNoMicrophone: (reason) => {
      goQuiet();
      setSpeech((was) => ({ number: task.number, off: reason, typing: was?.typing }));
    },
    // A reply stays, to be written, and so does a translation that takes a typed text. A usual word
    // task takes the place of a translation to say.
    onQuiet: () => {
      goQuiet();
      if (task.kind === "speak" && !said?.typing) void next();
    },
  };

  // A task with no answer goes at once, and counts no mistake.
  const markKnown = (id: string) => {
    const { number } = task;
    // A task that hides its word keeps it hidden in the message.
    const name = "word" in task ? script(task.word) : undefined;
    known.mark({ id, ...(name && { name }) }, true, () => {
      if (unanswered.current === number) void next();
    });
  };

  // With no answer at all there is nothing to show as a result.
  const close = () => (answered.current ? setEnded(true) : onLeave());
  const passed = Math.min(workout.minutes, Math.floor(clock.seconds / 60));

  // The left sheet: the time of the session, then what the task asks.
  const head = (
    <>
      <div className="flex items-center gap-4">
        <Progress
          aria-label="Время занятия"
          className="min-w-0 flex-1"
          value={Math.min(100, (clock.seconds / (workout.minutes * 60)) * 100)}
        />
        <Text as="span" variant="muted" className="shrink-0">
          {passed} из {workout.minutes} мин
        </Text>
      </div>
      {rest !== "open" && language === "sr" && (
        <ScriptToggle script={chosenScript} onChange={setScript} />
      )}
      {rest !== "open" && voiceEnd && (
        <Banner tone="hint" className={noticeClass}>
          {voiceEnd}
        </Banner>
      )}
    </>
  );

  // The end of the right sheet: the judgement of the answer, the way on and the way out.
  const foot = (
    <>
      {verdict && rest !== "open" && (
        <Verdict verdict={verdict} script={script} task={task} sent={sent} known={isKnown} />
      )}
      {problem && <Failure {...problem} />}
      {/* A translation to say has no other way on without voice; a typed answer is waited for. */}
      {(verdict || (task.kind === "speak" && said?.off && !said.typing)) && !problem && (
        <div className="flex flex-wrap items-center gap-2">
          {verdict?.rule && !verdict.correct && rest !== "open" && (
            <Button asChild variant="tint" size="xl">
              {/* A new tab, so the session stays as it is. */}
              <Link
                to={`/profiles/${profileId}/textbook/${verdict.rule.topicId}#${blockDomId(verdict.rule.entryId)}`}
                target="_blank"
              >
                Открыть правило
              </Link>
            </Button>
          )}
          <Button
            type="button"
            size="xl"
            className="ml-auto"
            disabled={nextTask.isPending}
            onClick={goOn}
          >
            {rest === "open" ? "Продолжить" : "Дальше"}
          </Button>
        </div>
      )}
      <Button type="button" variant="faint" size="lg" className={quietClass} onClick={close}>
        Закончить
      </Button>
    </>
  );

  return (
    <main aria-label="Тренажёр" className="flex w-full min-w-0 flex-col">
      {ended ? (
        <ResultScreen {...ids} script={script} onAgain={onAgain} onLeave={onLeave} />
      ) : (
        <Spread>
          {rest === "open" ? (
            <SpreadRow
              left={
                <Column className="gap-6">
                  {head}
                  <Text as="h2" variant="title">
                    Перерыв
                  </Text>
                  <Text variant="muted">
                    Половина занятия позади. Пока идёт перерыв, время не считается.
                  </Text>
                </Column>
              }
              right={<Column className="gap-4">{foot}</Column>}
            />
          ) : (
            <TaskView
              key={task.number}
              head={head}
              foot={foot}
              task={task}
              sent={sent}
              verdict={verdict}
              script={script}
              onAnswer={(given) => void answer(given)}
              onBroken={onBroken}
              speaking={speaking}
              mark={
                wordId &&
                (isKnown ? (
                  <Badge variant="secondary">Знаю</Badge>
                ) : (
                  <Button
                    type="button"
                    variant="plain"
                    size="inline"
                    // Under the heading on a phone, its text starts where the heading does.
                    className="-ml-3.25"
                    // The answer is on its way.
                    disabled={sent !== undefined && !verdict}
                    onClick={() => markKnown(wordId)}
                  >
                    Уже знаю
                  </Button>
                ))
              }
              hint={
                lines && (
                  <Banner tone="hint" className={noticeClass} title="Подсказка">
                    <Notes lines={lines} script={script} />
                  </Banner>
                )
              }
              help={
                lines || ("noHint" in task && task.noHint) ? (
                  <Button
                    type="button"
                    variant="tint"
                    size="xl"
                    onClick={() => void answer({ showAnswer: true })}
                  >
                    Показать ответ
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="marker"
                    size="xl"
                    disabled={getHint.isPending}
                    onClick={() => void showHint()}
                  >
                    Показать подсказку
                  </Button>
                )
              }
            />
          )}
          {/* A break has room for a drawing; a task has none. */}
          {rest === "open" && !problem && <Doodles screen="break" place="corner" />}
        </Spread>
      )}
      {/* Also over the result, so the last mark can be taken back. */}
      <Toast {...known.notice} />
    </main>
  );
}
