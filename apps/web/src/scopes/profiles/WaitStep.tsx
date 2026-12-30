import {
  useMaterialsAnalyzeAnyway,
  useMaterialsGetMaterial,
  useMaterialsRetryMaterial,
  useProfilesListProfiles,
} from "@airepetitor/contract/react-query";
import { useEffect, useRef, useState } from "react";
import { Banner } from "@/components/kit/banner.tsx";
import { CentredPage } from "@/components/kit/centred-page.tsx";
import { Hatching } from "@/components/kit/doodles.tsx";
import { EntrySheet } from "@/components/kit/entry-sheet.tsx";
import { Loading } from "@/components/kit/loading.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Text } from "@/components/ui/text.tsx";
import { MATERIAL_STATUS } from "@/shared/labels.ts";
import { FINAL_STATUSES, POLL_MS } from "@/shared/processing.ts";
import type { Material } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { LessonStop, actionFailure, sendingStopped } from "../intake/index.ts";

interface Props {
  materialId: string;
  /** The person came back to the page: the lesson says where the steps go on. */
  returned: boolean;
  /** The files of the lesson are not all on the server, or the lesson is gone. */
  onFiles: () => void;
  /** Opens the lesson page. */
  onLesson: (material: Material) => void;
}

/**
 * «Готовим урок»: the state of the first lesson until it opens, on a squared sheet with the names of
 * its files.
 */
export function WaitStep({ materialId, returned, onFiles, onLesson }: Props) {
  const query = useMaterialsGetMaterial(materialId, {
    query: {
      // The files step may have read the lesson a moment ago, and a ready one is not polled.
      refetchOnMount: "always",
      refetchInterval: ({ state }) =>
        state.data?.status === 404 ||
        (state.data?.status === 200 && FINAL_STATUSES.has(state.data.data.status))
          ? false
          : POLL_MS,
    },
  });
  const material = query.data?.status === 200 ? query.data.data : undefined;
  const profiles = useProfilesListProfiles().data;
  const language =
    profiles?.status === 200
      ? profiles.data.items.find((p) => p.id === material?.profileId)?.name
      : undefined;
  const retryMaterial = useMaterialsRetryMaterial();
  const analyzeAnyway = useMaterialsAnalyzeAnyway();
  const [actionError, setActionError] = useState<string | null>(null);

  // A new visit waits for the first answer about the lesson: it may lead elsewhere.
  const [arriving, setArriving] = useState(returned);
  // What was read before this page is not an answer about it now.
  const answer = query.isFetchedAfterMount ? query.data : undefined;
  const firstRead = useRef(returned);
  useEffect(() => {
    if (answer?.status === 404) return onFiles();
    if (answer?.status !== 200) return;
    const { status } = answer.data;
    const first = firstRead.current;
    firstRead.current = false;
    // A lesson that stopped before this visit opens as a page; one that stops now shows why here.
    const stoppedBefore = first && (status === "failed" || status === "noLanguage");
    if (sendingStopped(answer.data)) onFiles();
    else if (status === "digestReady" || stoppedBefore) onLesson(answer.data);
    else setArriving(false);
    // Only a new answer moves the steps on.
  }, [answer]);

  async function act(request: Parameters<typeof actionFailure>[0]) {
    setActionError(null);
    setActionError(await actionFailure(request));
  }

  const unread = !material && (query.isError || (query.data && query.data.status !== 404));
  if (arriving && !unread)
    return (
      <CentredPage>
        <Loading />
      </CentredPage>
    );

  return (
    <EntrySheet squared title="Готовим урок" lead="Страницу можно закрыть, урок сохранится">
      {material && (
        <>
          {material.status !== "noLanguage" && (
            <Text variant="ruled">Статус: {MATERIAL_STATUS[material.status]}</Text>
          )}
          <ul className="m-0 flex list-none flex-col p-0">
            {material.sources.map((source) => (
              <li key={source.id}>
                <Text as="div" variant="ruledMuted">
                  {source.fileName}
                </Text>
              </li>
            ))}
          </ul>
          {/* Only while the lesson is being prepared. */}
          {!FINAL_STATUSES.has(material.status) && <Hatching />}
          {/* Under the names, so that they stay on the squares when the lesson stops. */}
          <LessonStop
            material={material}
            language={language}
            analyzing={analyzeAnyway.isPending}
            onRetry={() => void act(() => retryMaterial.mutateAsync({ materialId: material.id }))}
            onAnalyzeAnyway={() =>
              void act(() => analyzeAnyway.mutateAsync({ materialId: material.id }))
            }
          />
        </>
      )}
      {unread && (
        <>
          <Banner tone="error">Не удалось узнать, как идёт урок: нет связи с сервером.</Banner>
          <Button type="button" onClick={() => void query.refetch()}>
            Повторить
          </Button>
        </>
      )}
      {actionError && <Banner tone="error">{actionError}</Banner>}
    </EntrySheet>
  );
}
