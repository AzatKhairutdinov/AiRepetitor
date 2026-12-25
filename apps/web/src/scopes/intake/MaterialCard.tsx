import {
  type MaterialsAnalyzeAnywayMutationResult,
  type MaterialsGetMaterialQueryResult,
  type MaterialsRetryMaterialMutationResult,
  type RetrySourceMutationResult,
  getMaterialsListMessagesQueryKey,
  useMaterialsAnalyzeAnyway,
  useMaterialsDeleteMaterial,
  useMaterialsGetDigest,
  useMaterialsGetMaterial,
  useMaterialsListMessages,
  useMaterialsRetryMaterial,
  useRetrySource,
} from "@airepetitor/contract/react-query";
import { keepPreviousData, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Banner } from "@/components/kit/banner.tsx";
import { EmptyState } from "@/components/kit/empty-state.tsx";
import { glassClass } from "@/components/kit/glass.tsx";
import { Loading } from "@/components/kit/loading.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Text } from "@/components/ui/text.tsx";
import { cn } from "@/lib/utils.ts";
import { FINAL_STATUSES, POLL_MS } from "@/shared/processing.ts";
import { useProfile } from "@/shared/profile.ts";
import type { Material } from "../../../../../libs/contract/src/client/api.schemas.ts";
import {
  MATERIAL_STATUS,
  TEXTBOOK_STATUS,
  languageDative,
  materialTitle,
} from "@/shared/labels.ts";
import { DigestView } from "../digest/index.ts";
import { AboutMaterial } from "./AboutMaterial.tsx";
import { dropFromLessons } from "./lessonList.ts";
import { UPLOAD_INTERRUPTED } from "./reasons.ts";

/**
 * Read the Material and its Chat every 5 s until the Material reaches a final state and its
 * Textbook edit is over. A call that failed or has no answer yet is read again.
 */
const shouldPoll = (res: MaterialsGetMaterialQueryResult | undefined) =>
  !res ||
  (res.status === 200 &&
    (!FINAL_STATUSES.has(res.data.status) || res.data.textbookStatus === "pending"));

/** The reason an action failed, shown beside its button. */
interface ActionError {
  at: "top" | "about";
  text: string;
}

/** The lesson of a Material: its Digest on the full width, «О материале» under it. */
export function MaterialCard() {
  const { materialId = "" } = useParams();
  const [actionError, setActionError] = useState<ActionError | null>(null);
  const { reload, profile } = useProfile();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const materialQuery = useMaterialsGetMaterial(materialId, {
    query: { refetchInterval: (query) => (shouldPoll(query.state.data) ? POLL_MS : false) },
  });
  const material = materialQuery.data?.status === 200 ? materialQuery.data.data : null;
  const missing = materialQuery.data !== undefined && materialQuery.data.status !== 200;

  // The status is part of the Chat's key: when it changes, the Chat is read again after it. The
  // Chat's last line is written before the status changes.
  const chat = useMaterialsListMessages(materialId, {
    query: {
      enabled: material !== null,
      queryKey: [...getMaterialsListMessagesQueryKey(materialId), material?.status],
      placeholderData: keepPreviousData,
      refetchInterval: shouldPoll(materialQuery.data) ? POLL_MS : false,
    },
  });
  const messages = chat.data?.status === 200 ? chat.data.data.items : [];

  // The Digest is final once shown; the Textbook edit after it does not change it.
  const digestQuery = useMaterialsGetDigest(materialId, {
    query: { enabled: material?.status === "digestReady", staleTime: Infinity },
  });
  const digest = digestQuery.data?.status === 200 ? digestQuery.data.data : null;
  // Materials processed before one Digest per Material have none.
  const noDigest = digestQuery.data !== undefined && digestQuery.data.status !== 200;

  const retryMaterial = useMaterialsRetryMaterial();
  const retrySource = useRetrySource();
  const analyzeAnyway = useMaterialsAnalyzeAnyway();
  const deleteMaterial = useMaterialsDeleteMaterial();

  // An upload that stopped halfway has no file to retry: the Learner deletes the Material.
  const interrupted = material?.errorReason === UPLOAD_INTERRUPTED;
  const status = material?.status;
  // The list of «Конспекты» shows the Material's name and status: read it again with each new status,
  // so a Material just uploaded or retried is there while its Processing runs.
  useEffect(() => {
    if (status !== undefined) reload();
  }, [status, reload]);

  /**
   * «Повторить» and «Всё равно разобрать»: the API answers with the Material back in the queue, or
   * why it cannot.
   */
  const retry = async (
    at: ActionError["at"],
    request: () => Promise<
      | MaterialsRetryMaterialMutationResult
      | RetrySourceMutationResult
      | MaterialsAnalyzeAnywayMutationResult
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

  const title = materialTitle(material);
  // Above the lesson: what did not go into «Учебник» or «Словарь».
  const editError =
    material.textbookStatus === "failed"
      ? TEXTBOOK_STATUS[material.textbookStatus]
      : material.wordsErrorReason;
  const retryMaterialNow = () =>
    void retry("top", () => retryMaterial.mutateAsync({ materialId: material.id }));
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

  // On paper the page prints its Digest only: the rest hides.
  return (
    <main className="flex w-full min-w-0 flex-col gap-4 print:block">
      {material.status === "digestReady" && editError && (
        <div className="flex flex-col items-start gap-3 print:hidden">
          <Banner tone="error">{editError}</Banner>
          <Button type="button" onClick={retryMaterialNow}>
            Повторить
          </Button>
        </div>
      )}
      {topError && <Banner tone="error">{topError}</Banner>}
      {digest ? (
        <DigestView
          // A lesson of its own for each Material: nothing chosen in one carries over. Its key differs
          // from that of «О материале»: two siblings with one key leave old lessons on the page.
          key={`digest-${material.id}`}
          digest={digest}
          title={title}
          language={profile.name}
          serbian={profile.language === "sr"}
          actions={lessonLinks}
        />
      ) : (
        // Until there is a lesson, the top of the page says what happens with the Material.
        <div
          className={cn(
            glassClass,
            "box-border flex flex-col items-start gap-3 rounded-panel p-6 wrap-break-word print:hidden",
          )}
        >
          <Text variant="muted">Конспект · {profile.name}</Text>
          <Text as="h1" variant="title">
            {title}
          </Text>
          {material.status === "noLanguage" ? (
            <>
              <Text>
                Не нашли здесь ничего по {languageDative(profile.name)}. Конспекта нет, в «Словарь»
                и «Учебник» ничего не добавили.
              </Text>
              <Button
                type="button"
                disabled={analyzeAnyway.isPending}
                onClick={() =>
                  void retry("top", () => analyzeAnyway.mutateAsync({ materialId: material.id }))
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
              <Text>У этого материала нет конспекта: его обработали раньше, по старой схеме.</Text>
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
      )}
      <AboutMaterial
        key={`about-${material.id}`}
        material={material}
        messages={messages}
        error={errorAt("about")}
        interrupted={interrupted}
        deleting={deleteMaterial.isPending}
        onRetrySource={(sourceId) =>
          void retry("about", () => retrySource.mutateAsync({ sourceId }))
        }
        onDelete={() => void remove(material)}
      />
    </main>
  );
}
