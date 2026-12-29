import {
  type MaterialsAnalyzeAnywayMutationResult,
  type MaterialsGetMaterialQueryResult,
  type MaterialsRetryMaterialMutationResult,
  type RetrySourceMutationResult,
  type TeamRedoMaterialMutationResult,
  getMaterialsGetDigestQueryKey,
  getMaterialsListMessagesQueryKey,
  getProfilesGetTextbookQueryKey,
  useMaterialsAnalyzeAnyway,
  useMaterialsDeleteMaterial,
  useMaterialsGetDigest,
  useMaterialsGetMaterial,
  useMaterialsListMessages,
  useMaterialsRetryMaterial,
  useRetrySource,
  useTeamListFlows,
  useTeamRedoMaterial,
} from "@airepetitor/contract/react-query";
import { keepPreviousData, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Banner } from "@/components/kit/banner.tsx";
import { Doodles } from "@/components/kit/doodles.tsx";
import { EmptyState } from "@/components/kit/empty-state.tsx";
import { Loading } from "@/components/kit/loading.tsx";
import { Pen } from "@/components/kit/pen.tsx";
import { Picker } from "@/components/kit/picker.tsx";
import { Spread, SpreadFull, SpreadRow } from "@/components/kit/spread.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Text } from "@/components/ui/text.tsx";
import { lessonNames } from "@/shared/lessonName.ts";
import { lessonNumber } from "@/shared/lessonNumber.ts";
import { FINAL_STATUSES, POLL_MS } from "@/shared/processing.ts";
import { useProfile } from "@/shared/profile.ts";
import { useRuleChecks } from "@/shared/ruleChecks.ts";
import type { Material } from "../../../../../libs/contract/src/client/api.schemas.ts";
import {
  MATERIAL_STATUS,
  TEXTBOOK_STATUS,
  languageDative,
  materialTitle,
  topicsLabel,
} from "@/shared/labels.ts";
import { DigestView, LessonHead } from "../digest/index.ts";
import { AboutMaterial } from "./AboutMaterial.tsx";
import { dropFromLessons } from "./lessonList.ts";
import { UPLOAD_INTERRUPTED } from "./reasons.ts";

const REDO_QUESTION =
  "Сделать урок заново? Репетитор ещё раз прочитает файлы и заменит Конспект, вклад урока в «Учебник» и слова урока в «Словаре».";

/**
 * Read the Material and its Chat every 5 s until the Material reaches a final state and its
 * Textbook edit and «Сделать заново» are over. A call that failed or has no answer yet is read again.
 */
const shouldPoll = (res: MaterialsGetMaterialQueryResult | undefined) =>
  !res ||
  (res.status === 200 &&
    (!FINAL_STATUSES.has(res.data.status) ||
      res.data.textbookStatus === "pending" ||
      res.data.redoState === "running"));

/** The reason an action failed, shown beside its button. */
interface ActionError {
  at: "top" | "about";
  text: string;
}

/** The heading of a lesson. It opens the list of the lessons, the newest first. */
function LessonHeading({ material, label }: { material: Material; label: string }) {
  const { profile, materials } = useProfile();
  const items = materials.map((m) => ({
    id: m.id,
    label: lessonNames(lessonNumber(materials, m.id), materialTitle(m)).list,
    hint:
      m.status === "digestReady" && m.blockCount
        ? topicsLabel(m.blockCount)
        : MATERIAL_STATUS[m.status],
    current: m.id === material.id,
    to: `/profiles/${profile.id}/materials/${m.id}`,
  }));
  return (
    <Text as="h1" variant="title">
      <Picker size="title" items={items} className="print:text-xl print:leading-normal">
        {label}
      </Picker>
    </Text>
  );
}

/** The lesson of a Material: its Digest on the open notebook, «О материале» under it. */
export function MaterialCard() {
  const { materialId = "" } = useParams();
  const [actionError, setActionError] = useState<ActionError | null>(null);
  const { reload, profile, materials, openUpload } = useProfile();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const materialQuery = useMaterialsGetMaterial(materialId, {
    query: { refetchInterval: (query) => (shouldPoll(query.state.data) ? POLL_MS : false) },
  });
  const material = materialQuery.data?.status === 200 ? materialQuery.data.data : null;
  const missing = materialQuery.data !== undefined && materialQuery.data.status !== 200;

  // The status and the redo's state are part of the Chat's key: when one changes, the Chat is read
  // again after it. The Chat's last line is written before either changes.
  const redoState = material?.redoState;
  const chat = useMaterialsListMessages(materialId, {
    query: {
      enabled: material !== null,
      queryKey: [
        ...getMaterialsListMessagesQueryKey(materialId),
        material?.status,
        ...(redoState ? [redoState] : []),
      ],
      placeholderData: keepPreviousData,
      refetchInterval: shouldPoll(materialQuery.data) ? POLL_MS : false,
    },
  });
  const messages = chat.data?.status === 200 ? chat.data.data.items : [];

  // A Digest once shown changes when the words of the lesson are saved, which gives «Слова» its
  // final list, and with «Сделать заново». A visit reads it again, over the one that is kept.
  const digestQuery = useMaterialsGetDigest(materialId, {
    query: { enabled: material?.status === "digestReady" },
  });
  const digest = digestQuery.data?.status === 200 ? digestQuery.data.data : null;
  // Materials processed before one Digest per Material have none.
  const noDigest = digestQuery.data !== undefined && digestQuery.data.status !== 200;
  // A fix goes into «Учебник» too, which the menu keeps.
  const ruleChecks = useRuleChecks(
    profile.id,
    (blockId) => ({ materialId, blockId }),
    () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: getMaterialsGetDigestQueryKey(materialId) }),
        queryClient.invalidateQueries({ queryKey: getProfilesGetTextbookQueryKey(profile.id) }),
      ]),
  );

  const retryMaterial = useMaterialsRetryMaterial();
  const retrySource = useRetrySource();
  const analyzeAnyway = useMaterialsAnalyzeAnyway();
  const deleteMaterial = useMaterialsDeleteMaterial();
  const redoMaterial = useTeamRedoMaterial();
  // As the menu does: the account is of the Team when the Team endpoint lets it in.
  const team = useTeamListFlows().data?.status === 200;

  // The save of the words and a redo change the shown Digest. When one of them ends while the lesson
  // is open, the Digest is read again.
  const changing = useRef<string | null>(null);
  useEffect(() => {
    if (!material) return;
    if (material.redoState === "running" || material.textbookStatus === "pending")
      changing.current = material.id;
    else if (changing.current === material.id) {
      changing.current = null;
      void queryClient.invalidateQueries({ queryKey: getMaterialsGetDigestQueryKey(material.id) });
    }
  }, [material, queryClient]);

  // An upload that stopped halfway has no file to retry: the Learner deletes the Material.
  const interrupted = material?.errorReason === UPLOAD_INTERRUPTED;
  const status = material?.status;
  // The list of «Конспекты» shows the Material's name and status: read it again with each new status,
  // so a Material just uploaded or retried is there while its Processing runs. A redo changes the
  // lesson with no new status.
  useEffect(() => {
    if (status !== undefined) reload();
  }, [status, redoState, reload]);

  /**
   * «Повторить», «Всё равно разобрать» and «Сделать заново»: the API answers with the Material back
   * in work, or why it cannot.
   */
  const retry = async (
    at: ActionError["at"],
    request: () => Promise<
      | MaterialsRetryMaterialMutationResult
      | RetrySourceMutationResult
      | MaterialsAnalyzeAnywayMutationResult
      | TeamRedoMaterialMutationResult
    >,
  ) => {
    setActionError(null);
    try {
      const res = await request();
      if (res.status !== 200) setActionError({ at, text: res.data.message });
    } catch {
      setActionError({ at, text: "Не удалось связаться с сервером, попробуйте ещё раз" });
    }
  };

  /** Deletes the whole Material with its Digest after a confirmation. */
  const remove = async (current: Material) => {
    // The upload of an «загружается» Material may still run elsewhere; the delete stops it.
    const question =
      current.status === "uploading"
        ? "Удалить материал? Если он загружается в другой вкладке, загрузка остановится."
        : "Удалить материал вместе с конспектом?";
    if (!window.confirm(question)) return;
    setActionError(null);
    try {
      // The Learner said yes, so Processing that still runs stops with the delete.
      const res = await deleteMaterial.mutateAsync({
        materialId: current.id,
        params: { stopProcessing: true },
      });
      if (res.status === 204) {
        // The home page picks the next lesson at once, so the removed one leaves the list first.
        dropFromLessons(queryClient, current.profileId, current.id);
        void navigate(`/profiles/${current.profileId}`);
      } else setActionError({ at: "about", text: res.data.message });
    } catch {
      setActionError({ at: "about", text: "Не удалось связаться с сервером, попробуйте ещё раз" });
    }
  };

  if (missing)
    return (
      <main>
        <EmptyState title="Материал не найден." />
      </main>
    );
  if (!material)
    return (
      <main>
        <Loading />
      </main>
    );

  // A lesson just uploaded has no number: it is not in the list until the list is read again.
  const names = lessonNames(lessonNumber(materials, material.id), materialTitle(material));
  // Above the lesson: what did not go into «Учебник» or «Словарь».
  const editError =
    material.textbookStatus === "failed"
      ? TEXTBOOK_STATUS[material.textbookStatus]
      : material.wordsErrorReason;
  const retryMaterialNow = () =>
    void retry("top", () => retryMaterial.mutateAsync({ materialId: material.id }));
  const redo = (at: ActionError["at"]) =>
    void retry(at, () => redoMaterial.mutateAsync({ materialId: material.id }));
  // «Сделать заново» is for the Team, on a lesson whose «Конспект» and «Учебник» are done.
  const canRedo =
    team &&
    digest !== null &&
    !material.redoState &&
    (!material.textbookStatus || material.textbookStatus === "done");
  const textbookLink = (
    <Button asChild variant="outline">
      <Link to={`/profiles/${profile.id}/textbook`}>Открыть учебник</Link>
    </Button>
  );
  // Under the lesson: where its words and its rules are now.
  const lessonLinks = (
    <>
      <Button asChild variant="outline">
        <Link to={`/profiles/${profile.id}/dictionary`}>Слова урока в словаре</Link>
      </Button>
      {textbookLink}
    </>
  );
  const errorAt = (at: ActionError["at"]) => (actionError?.at === at ? actionError.text : null);
  const topError = errorAt("top");

  const heading = <LessonHeading material={material} label={names.heading} />;
  const upload = (
    <Button type="button" onClick={openUpload}>
      Загрузить материал
    </Button>
  );
  const notices =
    (material.status === "digestReady" && editError) || material.redoState || topError ? (
      <>
        {material.status === "digestReady" && editError && (
          <div className="flex flex-col items-start gap-2">
            <Banner tone="error">{editError}</Banner>
            <Button type="button" onClick={retryMaterialNow}>
              Повторить
            </Button>
          </div>
        )}
        {material.redoState === "running" && (
          <Banner>Делаю урок заново. Пока виден прежний Конспект.</Banner>
        )}
        {material.redoState === "failed" && (
          <div className="flex flex-col items-start gap-2">
            <Banner tone="error">{material.redoErrorReason}</Banner>
            {team && (
              <Button type="button" disabled={redoMaterial.isPending} onClick={() => redo("top")}>
                Повторить
              </Button>
            )}
          </div>
        )}
        {topError && <Banner tone="error">{topError}</Banner>}
      </>
    ) : null;
  const about = (
    <AboutMaterial
      material={material}
      messages={messages}
      error={errorAt("about")}
      interrupted={interrupted}
      deleting={deleteMaterial.isPending}
      onRetrySource={(sourceId) => void retry("about", () => retrySource.mutateAsync({ sourceId }))}
      onDelete={() => void remove(material)}
      redo={
        canRedo
          ? {
              blocked: material.redoBlockedReason,
              pending: redoMaterial.isPending,
              onStart: () => {
                if (window.confirm(REDO_QUESTION)) redo("about");
              },
            }
          : undefined
      }
    />
  );

  // On paper the page prints its Digest only: the rest hides.
  return (
    <main className="w-full min-w-0">
      {/*
       * A lesson of its own for each Material: nothing chosen or drawn in one carries over. The
       * drawing on the waiting screen goes when the Digest replaces it.
       */}
      <Pen key={`${material.id} ${digest ? "lesson" : "waiting"}`}>
        {digest ? (
          <DigestView
            lesson={{ profileId: profile.id, materialId: material.id }}
            digest={digest}
            heading={heading}
            title={names.line}
            aside={upload}
            notices={notices}
            serbian={profile.language === "sr"}
            actions={lessonLinks}
            checks={ruleChecks}
            doodles={<Doodles screen="lesson" place="margin" />}
          >
            {about}
          </DigestView>
        ) : (
          // Until there is a lesson, the top of the page says what happens with the Material.
          <Spread className="wrap-break-word print:hidden">
            <LessonHead heading={heading} title={names.line} aside={upload} />
            {notices && <SpreadFull className="flex flex-col gap-2 pt-4">{notices}</SpreadFull>}
            <SpreadRow
              className="pt-6"
              left={
                <div className="flex flex-col items-start gap-2">
                  {material.status === "noLanguage" ? (
                    <>
                      <Text>
                        Не нашли здесь ничего по {languageDative(profile.name)}. Конспекта нет, в
                        «Словарь» и «Учебник» ничего не добавили.
                      </Text>
                      <Button
                        type="button"
                        disabled={analyzeAnyway.isPending}
                        onClick={() =>
                          void retry("top", () =>
                            analyzeAnyway.mutateAsync({ materialId: material.id }),
                          )
                        }
                      >
                        Всё равно разобрать
                      </Button>
                    </>
                  ) : (
                    material.status !== "digestReady" && (
                      <Text>Статус: {MATERIAL_STATUS[material.status]}</Text>
                    )
                  )}
                  {material.errorReason && <Banner tone="error">{material.errorReason}</Banner>}
                  {material.status === "failed" && !interrupted && (
                    <Button type="button" onClick={retryMaterialNow}>
                      Повторить
                    </Button>
                  )}
                  {noDigest && (
                    <>
                      <Text>
                        У этого материала нет конспекта: его обработали раньше, по старой схеме.
                      </Text>
                      {textbookLink}
                    </>
                  )}
                  {digestQuery.isLoading && <Loading />}
                  {digestQuery.isError && (
                    <>
                      <Banner tone="error">Не удалось загрузить конспект</Banner>
                      <Button type="button" onClick={() => void digestQuery.refetch()}>
                        Повторить
                      </Button>
                    </>
                  )}
                </div>
              }
              right={
                !FINAL_STATUSES.has(material.status) && (
                  <Text variant="lead">
                    Пока ждёте, можно порисовать.
                    <br />
                    Ручка справа внизу.
                  </Text>
                )
              }
            />
            <SpreadFull className="pt-6">{about}</SpreadFull>
            {/* A lesson that waits has doodles; one that failed or that loads has none. */}
            {!FINAL_STATUSES.has(material.status) && !material.errorReason && !topError && (
              <Doodles screen="lesson" place="margin" />
            )}
          </Spread>
        )}
      </Pen>
    </main>
  );
}
