// «Домашка» of one lesson: it opens the homework, saves what the Learner writes, checks a part and
// shows the part that the Learner picks. The parts are in HomeworkRead.tsx, HomeworkGaps.tsx and
// HomeworkWrite.tsx, the end is in HomeworkResult.tsx. Each stands on the two sheets of the
// notebook. The first opening of a lesson makes its homework, so it takes a while.
import {
  trainerOpenHomework,
  useTrainerCheckHomeworkPart,
  useTrainerOpenHomework,
  useTrainerSaveHomeworkAnswers,
} from "@airepetitor/contract/react-query";
import { latinToCyrillic } from "@airepetitor/formats/serbian";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type * as React from "react";
import { useEffect, useRef, useState } from "react";
import { Loading } from "@/components/kit/loading.tsx";
import { Spread } from "@/components/kit/spread.tsx";
import { UnderlineTabs } from "@/components/kit/underline-tabs.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Text } from "@/components/ui/text.tsx";
import { ScriptToggle, useSerbianScript } from "@/shared/serbian/script.tsx";
import type {
  Homework,
  HomeworkAnswers,
  HomeworkPartName,
  Profile,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { FAILED, Failure, NO_LINK, type Problem } from "./Failure.tsx";
import { HomeworkGaps } from "./HomeworkGaps.tsx";
import { type Draft, type PartProps, Sheets } from "./homeworkPart.tsx";
import { HomeworkRead } from "./HomeworkRead.tsx";
import { HomeworkResult } from "./HomeworkResult.tsx";
import { HomeworkWrite } from "./HomeworkWrite.tsx";
import { quietClass } from "./task.tsx";
import { SEND_AGAIN } from "./SessionScreen.tsx";

/** How often the screen asks again while another request makes the homework. */
const POLL_MS = 3_000;
/** The pause after the last key before the answers are saved. */
const SAVE_PAUSE_MS = 800;

const PARTS = ["read", "gaps", "write"] as const;
const PART_NAMES: Record<HomeworkPartName, string> = {
  read: "Прочитать",
  gaps: "Заполнить",
  write: "Написать",
};

export const homeworkKey = (profileId: string, materialId: string) =>
  ["trainerHomework", profileId, materialId] as const;

/** The open notebook that «Домашка» stands on. */
function Frame({ children }: { children: React.ReactNode }) {
  return (
    <main aria-label="Тренажёр" className="flex w-full min-w-0 flex-col">
      <Spread>{children}</Spread>
    </main>
  );
}

/** «Домашка» and the lesson it is of. */
function Title({ lesson }: { lesson: string }) {
  return (
    <div>
      <Text as="h1" variant="sheetTitle">
        Домашка
      </Text>
      <Text variant="lead" className="wrap-break-word">
        {lesson}
      </Text>
    </div>
  );
}

function Exit({ onLeave }: { onLeave: () => void }) {
  return (
    <Button type="button" variant="faint" size="lg" className={quietClass} onClick={onLeave}>
      Выйти, ответы сохранятся
    </Button>
  );
}

/** What the screen shows while the model writes the homework. */
function Making() {
  return (
    <div role="status" className="flex flex-col gap-2">
      <Text as="h2" variant="heading">
        Готовим домашку
      </Text>
      <Text>Пишем текст для чтения, пропуски и тему для письма. Это займёт пару минут.</Text>
    </div>
  );
}

/**
 * Saves the answers a moment after the last change, one request after another. A request that fails
 * keeps its answers for the next one.
 */
function useSaver(profileId: string, materialId: string, onStale: () => void) {
  const send = useTrainerSaveHomeworkAnswers(SEND_AGAIN);
  const pending = useRef<HomeworkAnswers>({});
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const sending = useRef(Promise.resolve(true));
  const [failed, setFailed] = useState<string>();

  /** Sends what waits now. False when it did not reach the server. */
  const flush = () => {
    clearTimeout(timer.current);
    sending.current = sending.current.then(async () => {
      const data = pending.current;
      if (Object.keys(data).length === 0) return true;
      pending.current = {};
      let reason: string;
      try {
        const res = await send.mutateAsync({ profileId, materialId, data });
        // Another device checked this part: it takes no more answers.
        if (res.status === 409) onStale();
        if (res.status === 200 || res.status === 409) {
          setFailed(undefined);
          return true;
        }
        reason = res.data.message || FAILED;
      } catch {
        reason = NO_LINK;
      }
      // What was written since then is newer.
      pending.current = { ...data, ...pending.current };
      setFailed(`${reason} Ответы ещё не сохранены.`);
      return false;
    });
    return sending.current;
  };

  const save = (answers: HomeworkAnswers) => {
    pending.current = { ...pending.current, ...answers };
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), SAVE_PAUSE_MS);
  };

  // The latest `flush`, for the moment the screen goes or the page is put away.
  const last = useRef(flush);
  last.current = flush;
  useEffect(() => {
    const away = () => void last.current();
    window.addEventListener("pagehide", away);
    document.addEventListener("visibilitychange", away);
    return () => {
      window.removeEventListener("pagehide", away);
      document.removeEventListener("visibilitychange", away);
      away();
    };
  }, []);

  return { save, flush, failed };
}

const draftOf = ({ read, gaps, write }: Homework): Draft => ({
  choices: read!.choices.map((c) => c.chosen ?? -1),
  questions: read!.questions.map((q) => (read!.checked ? "" : (q.text ?? ""))),
  gaps: gaps!.gaps.map((g) => (gaps!.checked ? "" : (g.text ?? ""))),
  text: write!.text ?? "",
});

/** A homework that is made: its three parts and its end. */
function Parts({
  homework,
  lesson,
  profileId,
  language,
  inLanguage,
  refetch,
  onLeave,
}: {
  homework: Homework;
  /** «Урок 3. В кафе». */
  lesson: string;
  profileId: string;
  language: Profile["language"];
  inLanguage: string;
  /** Reads the homework again, and gives it when the server answered. */
  refetch: () => Promise<Homework | undefined>;
  onLeave: () => void;
}) {
  const { materialId } = homework;
  const client = useQueryClient();
  const check = useTrainerCheckHomeworkPart();
  const saver = useSaver(profileId, materialId, () => void refetch());
  const read = homework.read!;
  const gaps = homework.gaps!;
  const write = homework.write!;
  // A homework that was done when it opened is for reading only.
  const [readOnly] = useState(homework.done);
  const [draft, setDraft] = useState(() => draftOf(homework));
  const [part, setPart] = useState<HomeworkPartName | "result">(() =>
    homework.done ? "result" : (PARTS.find((p) => !homework[p]!.checked) ?? "result"),
  );
  // «Изменить текст» that had no check yet, e.g. from another visit.
  const [editing, setEditing] = useState(
    () => !homework.done && write.text !== undefined && write.editable === true,
  );
  const [checking, setChecking] = useState<HomeworkPartName>();
  const [problem, setProblem] = useState<Problem>();
  const [chosenScript, setScript] = useSerbianScript();
  const script = (text: string) =>
    language === "sr" && chosenScript === "cyrillic" ? latinToCyrillic(text) : text;

  const change = (answers: HomeworkAnswers) => {
    setDraft((was) => ({ ...was, ...answers }));
    saver.save(answers);
  };

  const checkPart = async (name: HomeworkPartName) => {
    setProblem(undefined);
    setChecking(name);
    const retry = () => void checkPart(name);
    const checked = () => {
      if (name === "write") setEditing(false);
    };
    try {
      // The check takes the saved answers; a failed save says so itself.
      if (!(await saver.flush())) return;
      const res = await check.mutateAsync({ profileId, materialId, data: { part: name } });
      if (res.status === 200) {
        client.setQueryData(homeworkKey(profileId, materialId), res);
        return checked();
      }
      // Another device can have checked the part.
      if (res.status === 409 && !editing && (await refetch())?.[name]?.checked) return checked();
      setProblem(
        res.status === 404
          ? { reason: res.data.message || FAILED, action: "К началу", run: onLeave }
          : { reason: res.data.message || FAILED, action: "Повторить", run: retry },
      );
    } catch {
      setProblem({ reason: NO_LINK, action: "Повторить", run: retry });
    } finally {
      setChecking(undefined);
    }
  };

  // With answers that could not be saved, a second «Выйти» leaves without them.
  const leave = async () => {
    if (saver.failed || (await saver.flush())) onLeave();
  };

  const show = (next: HomeworkPartName | "result") => {
    setProblem(undefined);
    setPart(next);
    void saver.flush();
  };

  /** The next part with no check, else the next in order, else the end. */
  const after = (name: HomeworkPartName) => {
    const i = PARTS.indexOf(name);
    const rest = [...PARTS.slice(i + 1), ...PARTS.slice(0, i)];
    return rest.find((p) => !homework[p]!.checked) ?? PARTS[i + 1] ?? "result";
  };

  const failure: Problem | undefined = saver.failed
    ? { reason: saver.failed, action: "Повторить", run: () => void saver.flush() }
    : problem;
  const toggle = language === "sr" && <ScriptToggle script={chosenScript} onChange={setScript} />;
  const head = (
    <>
      <Title lesson={lesson} />
      <UnderlineTabs
        label="Части домашки"
        tabs={PARTS.map((name) => ({
          id: name,
          name: PART_NAMES[name],
          done: homework[name]!.checked,
        }))}
        value={part}
        onChange={(name) => show(name as HomeworkPartName)}
      />
      {toggle}
    </>
  );
  const foot = (
    <>
      {failure && <Failure {...failure} />}
      <Exit onLeave={() => void leave()} />
    </>
  );

  const props = (name: HomeworkPartName, checked: boolean): PartProps => ({
    draft,
    language,
    script,
    locked: checking === name,
    onChange: change,
    head,
    foot,
    action: checked ? (
      <Button type="button" size="xl" className="self-end" onClick={() => show(after(name))}>
        Дальше
      </Button>
    ) : (
      <Button
        type="button"
        size="xl"
        className="self-end"
        disabled={checking !== undefined}
        onClick={() => void checkPart(name)}
      >
        {checking === name ? "Проверяем…" : "Проверить"}
      </Button>
    ),
  });

  return (
    <Frame>
      {part === "read" && (
        <HomeworkRead read={read} inLanguage={inLanguage} {...props("read", read.checked)} />
      )}
      {part === "gaps" && <HomeworkGaps gaps={gaps} {...props("gaps", gaps.checked)} />}
      {part === "write" && (
        <HomeworkWrite
          write={write}
          inLanguage={inLanguage}
          editing={!write.checked || editing}
          onEdit={
            write.editable && !readOnly
              ? () => {
                  // The right form is what the Learner changes.
                  change({ text: script((write.result ?? []).map((p) => p.text).join("")) });
                  setEditing(true);
                }
              : undefined
          }
          {...props("write", write.checked && !editing)}
        />
      )}
      {part === "result" && (
        <HomeworkResult
          homework={homework}
          lesson={lesson}
          script={script}
          head={toggle}
          foot={failure && <Failure {...failure} />}
          onReview={() => show("read")}
          onLeave={onLeave}
        />
      )}
    </Frame>
  );
}

export function HomeworkScreen({
  profileId,
  language,
  languageName,
  materialId,
  lesson,
  made,
  onLeave,
}: {
  profileId: string;
  language: Profile["language"];
  /** The name of the language, «Испанский». */
  languageName: string;
  materialId: string;
  /** «Урок 3. В кафе». */
  lesson: string;
  /** The homework was made before, so it opens at once. */
  made: boolean;
  onLeave: () => void;
}) {
  const client = useQueryClient();
  const key = homeworkKey(profileId, materialId);
  const opened = useQuery({
    queryKey: key,
    queryFn: () => trainerOpenHomework(profileId, materialId, {}),
    // Each visit reads the answers again: another device can have written more.
    gcTime: 0,
    staleTime: Number.POSITIVE_INFINITY,
    refetchInterval: ({ state }) =>
      state.data?.status === 200 && state.data.data.status === "making" ? POLL_MS : false,
  });
  const remake = useTrainerOpenHomework();
  const [problem, setProblem] = useState<Problem>();

  const again = async () => {
    setProblem(undefined);
    const retry = () => void again();
    try {
      const res = await remake.mutateAsync({ profileId, materialId, data: { retry: true } });
      if (res.status === 200) return client.setQueryData(key, res);
      setProblem({ reason: res.data.message || FAILED, action: "Повторить", run: retry });
    } catch {
      setProblem({ reason: NO_LINK, action: "Повторить", run: retry });
    }
  };

  const refetch = async () => {
    const { data } = await opened.refetch();
    return data?.status === 200 ? data.data : undefined;
  };

  const res = opened.data;
  const homework = res?.status === 200 ? res.data : undefined;
  if (homework?.status === "ready")
    return (
      <Parts
        homework={homework}
        lesson={lesson}
        profileId={profileId}
        language={language}
        // «по-испански», «по-сербски».
        inLanguage={`по-${languageName.toLowerCase().replace(/ий$/, "и")}`}
        refetch={refetch}
        onLeave={onLeave}
      />
    );

  const reread = () => void opened.refetch();
  const failure: Problem | undefined = remake.isPending
    ? undefined
    : (problem ??
      (res && res.status !== 200
        ? res.status === 404
          ? { reason: res.data.message || FAILED, action: "К началу", run: onLeave }
          : { reason: res.data.message || FAILED, action: "Повторить", run: reread }
        : opened.isError
          ? { reason: NO_LINK, action: "Повторить", run: reread }
          : homework?.status === "failed"
            ? homework.retry
              ? { reason: homework.reason!, action: "Повторить", run: () => void again() }
              : { reason: homework.reason!, action: "К началу", run: onLeave }
            : undefined));
  return (
    <Frame>
      <Sheets
        left={
          <>
            <Title lesson={lesson} />
            {failure ? (
              <Failure {...failure} />
            ) : remake.isPending || homework?.status === "making" || !made ? (
              <Making />
            ) : (
              <Loading />
            )}
          </>
        }
        right={<Exit onLeave={onLeave} />}
      />
    </Frame>
  );
}
