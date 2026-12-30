import {
  type MaterialsGetMaterialQueryResult,
  getMaterialsGetDigestQueryKey,
  getMaterialsGetMaterialQueryKey,
  getTutorClassesListLessonsQueryKey,
  useMaterialsAnalyzeAnyway,
  useMaterialsGetDigest,
  useMaterialsGetMaterial,
  useMaterialsRetryMaterial,
  useTutorClassesCorrectLesson,
  useTutorClassesGiveLesson,
} from "@airepetitor/contract/react-query";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { Tick } from "@/components/kit/drawn.tsx";
import { Loading } from "@/components/kit/loading.tsx";
import { Picker } from "@/components/kit/picker.tsx";
import { Spread, SpreadFull } from "@/components/kit/spread.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Field, FieldLabel } from "@/components/ui/field.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Text } from "@/components/ui/text.tsx";
import { TEXTBOOK_STATUS, materialTitle } from "@/shared/labels.ts";
import { FINAL_STATUSES, POLL_MS } from "@/shared/processing.ts";
import type { Digest } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { DigestView, LessonHead, cleanDigest } from "../digest/index.ts";
import { LessonStop, UPLOAD_INTERRUPTED, actionFailure } from "../intake/index.ts";
import { useClass, useLanguageName } from "./classroom.ts";
import { Failure, Sheet } from "./Failure.tsx";
import { GivePanel } from "./GivePanel.tsx";
import { lessonDate, lessonState } from "./lessonStatus.ts";
import { readFailure, sendFailure } from "./reasons.ts";
import { useLessons } from "./useLessons.ts";

/** A lesson is read again while it, the Textbook edit of it or its redo runs. */
const moving = (res: MaterialsGetMaterialQueryResult | undefined) =>
  !res ||
  (res.status === 200 &&
    (!FINAL_STATUSES.has(res.data.status) ||
      res.data.textbookStatus === "pending" ||
      res.data.redoState === "running"));

/** What «Сохранить» sends: «Тема» and the lesson. */
interface Correction {
  topic: string;
  digest: Digest;
}

const givenWords = (ticked: number, all: number) => {
  if (all === 0) return "Выдан. Его увидит каждый, кого вы добавите";
  return ticked === all ? "Выдан всему классу" : `Выдан, учеников: ${ticked}`;
};

/**
 * One lesson of a class: it looks like «Конспект», and its Tutor changes each text in place, then
 * gives it to the class.
 */
export function LessonPage() {
  const { lessonId = "" } = useParams();
  // Another lesson starts with no correction.
  return <LessonSheet key={lessonId} lessonId={lessonId} />;
}

function LessonSheet({ lessonId }: { lessonId: string }) {
  const { classroom } = useClass();
  const lessons = useLessons(classroom.id);
  const materialQuery = useMaterialsGetMaterial(lessonId, {
    query: { refetchInterval: (query) => (moving(query.state.data) ? POLL_MS : false) },
  });
  const material = materialQuery.data?.status === 200 ? materialQuery.data.data : undefined;
  const ready = material?.status === "digestReady";
  const digestQuery = useMaterialsGetDigest(lessonId, { query: { enabled: ready } });
  const saved = digestQuery.data?.status === 200 ? digestQuery.data.data : undefined;
  const languageName = useLanguageName();
  const correctLesson = useTutorClassesCorrectLesson();
  const giveLesson = useTutorClassesGiveLesson();
  const retryMaterial = useMaterialsRetryMaterial();
  const analyzeAnyway = useMaterialsAnalyzeAnyway();
  const queryClient = useQueryClient();
  // The changes of the Tutor, until «Сохранить» or «Отменить правки».
  const [draft, setDraft] = useState<Correction>();
  // The ticked learners, while «Кому выдать» is open.
  const [ticked, setTicked] = useState<string[]>();
  const [said, setSaid] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);

  const items = lessons.data?.status === 200 ? lessons.data.data.items : undefined;
  const lesson = items?.find((l) => l.id === lessonId);
  const unread =
    readFailure(lessons.data, lessons.isError) ??
    readFailure(materialQuery.data, materialQuery.isError) ??
    readFailure(digestQuery.data, digestQuery.isError);
  const back = `/tutor/classes/${classroom.id}`;

  if (unread !== undefined)
    return (
      <Sheet>
        <Failure
          reason={unread}
          onRetry={() => {
            void lessons.refetch();
            void materialQuery.refetch();
            if (ready) void digestQuery.refetch();
          }}
        />
        <Button asChild variant="link" size="flush">
          <Link to={back}>Все уроки класса</Link>
        </Button>
      </Sheet>
    );
  if (items && !lesson)
    return (
      <Sheet>
        <Text>Этого урока нет.</Text>
        <Button asChild variant="link" size="flush">
          <Link to={back}>Все уроки класса</Link>
        </Button>
      </Sheet>
    );
  if (!items || !lesson || !material || (ready && !saved))
    return (
      <Sheet>
        <Loading />
      </Sheet>
    );

  const state = lessonState({ ...material, givenAt: lesson.givenAt });
  const editable = state !== "preparing" && material.redoState !== "running";
  const shown = draft ?? (saved && { topic: material.title ?? "", digest: saved });
  const members = classroom.learners;

  const change = (part: Partial<Correction>) => {
    setSaid(undefined);
    setDraft({ ...shown!, ...part });
  };

  const refresh = () =>
    Promise.all(
      [
        getMaterialsGetMaterialQueryKey(lessonId),
        getMaterialsGetDigestQueryKey(lessonId),
        getTutorClassesListLessonsQueryKey(classroom.id),
      ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );

  /** Sends a change; `then` runs when it went through. */
  async function act(request: Parameters<typeof sendFailure>[0], then: () => Promise<void>) {
    setBusy(true);
    setSaid(undefined);
    setProblem(undefined);
    const reason = await sendFailure(request);
    if (reason === undefined) await then();
    setProblem(reason);
    setBusy(false);
  }

  function save(sent: Correction) {
    const data = { topic: sent.topic.trim(), digest: cleanDigest(sent.digest) };
    void act(
      () => correctLesson.mutateAsync({ classId: classroom.id, lessonId, data }),
      async () => {
        queryClient.setQueryData<typeof digestQuery.data>(
          getMaterialsGetDigestQueryKey(lessonId),
          (old) => (old?.status === 200 ? { ...old, data: data.digest } : old),
        );
        await refresh();
        // A change made while the lesson was on its way stays.
        setDraft((current) => (current === sent ? undefined : current));
        setSaid("Сохранено");
      },
    );
  }

  function give(learnerIds: string[]) {
    if (members.length > 0 && learnerIds.length === 0)
      return setProblem("Отметьте хотя бы одного ученика");
    void act(
      () => giveLesson.mutateAsync({ classId: classroom.id, lessonId, data: { learnerIds } }),
      async () => {
        await refresh();
        setTicked(undefined);
        setSaid(givenWords(learnerIds.length, members.length));
      },
    );
  }

  /** «Повторить» and «Всё равно разобрать»: the lesson goes back to work. */
  async function goOn(request: Parameters<typeof actionFailure>[0]) {
    setProblem(undefined);
    const reason = await actionFailure(request);
    if (reason === null) await refresh();
    else setProblem(reason);
  }
  const retry = () => void goOn(() => retryMaterial.mutateAsync({ materialId: lessonId }));

  const pickItems = [
    { id: "all", label: "Все уроки класса", to: back },
    ...items.map((l) => ({
      id: l.id,
      label: materialTitle(l),
      hint: lessonDate(l.createdAt),
      current: l.id === lessonId,
      to: `${back}/lessons/${l.id}`,
    })),
  ];
  const heading = (
    <div className="flex flex-col items-start gap-2">
      <Text as="h1" variant="title">
        <Picker size="title" items={pickItems}>
          <span className="sr-only">Урок: </span>
          {materialTitle(material)}
        </Picker>
      </Text>
      <Text variant="muted">
        {classroom.name}, {lessonDate(material.createdAt)}
      </Text>
      {editable && shown && !ticked && (
        <Field className="mt-4 self-stretch">
          <FieldLabel htmlFor="lesson-topic">Тема урока</FieldLabel>
          <Input
            id="lesson-topic"
            variant="line"
            maxLength={200}
            value={shown.topic}
            onChange={(e) => change({ topic: e.target.value })}
          />
        </Field>
      )}
    </div>
  );

  if (!shown || state === "preparing") {
    const stopped = material.status === "failed" || material.status === "noLanguage";
    return (
      <Spread>
        <LessonHead heading={heading} />
        <SpreadFull className="flex max-w-3xl flex-col items-start gap-4 pt-6">
          {stopped ? (
            <LessonStop
              material={material}
              language={languageName(classroom.language)}
              analyzing={analyzeAnyway.isPending}
              onRetry={retry}
              onAnalyzeAnyway={() =>
                void goOn(() => analyzeAnyway.mutateAsync({ materialId: lessonId }))
              }
            />
          ) : (
            <Text role="status">Готовим конспект, слова и домашку. Страницу можно закрыть.</Text>
          )}
          {/* A broken upload has no file to retry: the lesson is loaded again. */}
          {material.errorReason === UPLOAD_INTERRUPTED && (
            <Button asChild variant="link" size="flush">
              <Link to={back}>Загрузить урок заново</Link>
            </Button>
          )}
          {problem && <Failure reason={problem} />}
        </SpreadFull>
      </Spread>
    );
  }

  const aside = (
    <div className="flex w-full flex-col items-end gap-2">
      <div className="flex flex-wrap items-center justify-end gap-4">
        {draft ? (
          <>
            <Button type="button" disabled={busy} onClick={() => save(draft)}>
              Сохранить
            </Button>
            <Button
              type="button"
              variant="link"
              size="flush"
              disabled={busy}
              onClick={() => {
                setDraft(undefined);
                setProblem(undefined);
              }}
            >
              Отменить правки
            </Button>
          </>
        ) : (
          editable &&
          state === "check" &&
          !ticked && (
            <Button
              type="button"
              disabled={busy}
              onClick={() =>
                members.length === 0 ? give([]) : setTicked(members.map((l) => l.id))
              }
            >
              Выдать классу
            </Button>
          )
        )}
      </div>
      {problem && !ticked && <Failure reason={problem} />}
      {said && <Text role="status">{said}</Text>}
      {!said && !draft && !ticked && editable && state === "check" && (
        <Text variant="muted">
          Ученики его пока не видят. Нажмите на любое слово, чтобы исправить.
        </Text>
      )}
      {!said && !draft && state === "given" && (
        <p className="m-0 flex items-center gap-1">
          <Tick />
          Выдан. Правки ученики увидят, когда вы их сохраните.
        </p>
      )}
      {ticked && (
        <GivePanel
          learners={members}
          ticked={ticked}
          problem={problem}
          busy={busy}
          onTick={(ids) => {
            setProblem(undefined);
            setTicked(ids);
          }}
          onGive={() => give(ticked)}
          onCancel={() => {
            setProblem(undefined);
            setTicked(undefined);
          }}
        />
      )}
    </div>
  );
  const editError =
    material.textbookStatus === "failed" ? TEXTBOOK_STATUS.failed : material.wordsErrorReason;
  return (
    <DigestView
      digest={shown.digest}
      heading={heading}
      aside={aside}
      notices={editError && <Failure reason={editError} onRetry={retry} />}
      serbian={classroom.language === "sr"}
      // The lesson takes no change while the Tutor chooses whom to give it to.
      onEdit={editable && !ticked ? (digest) => change({ digest }) : undefined}
    />
  );
}
