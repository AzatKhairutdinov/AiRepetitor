import {
  type MaterialsGetMaterialQueryResult,
  type MaterialsRetryMaterialMutationResult,
  type ProfileMaterialsListMaterialsQueryResult,
  type RetrySourceMutationResult,
  getMaterialsListMessagesQueryKey,
  getProfileMaterialsListMaterialsQueryKey,
  useMaterialsDeleteMaterial,
  useMaterialsGetDigest,
  useMaterialsGetMaterial,
  useMaterialsListMessages,
  useMaterialsRetryMaterial,
  useRetrySource,
} from "@airepetitor/contract/react-query";
import { keepPreviousData, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { Banner } from "@/components/kit/banner.tsx";
import { EmptyState } from "@/components/kit/empty-state.tsx";
import { Loading } from "@/components/kit/loading.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Text } from "@/components/ui/text.tsx";
import { useProfile } from "@/shared/profile.ts";
import type {
  Material,
  MaterialStatus,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { MATERIAL_STATUS, SOURCE_STATUS, TEXTBOOK_STATUS, materialTitle } from "@/shared/labels.ts";
import { DigestView } from "../digest/index.ts";
import { UPLOAD_INTERRUPTED } from "./reasons.ts";
import { TextbookPanel } from "../textbook/index.ts";

const POLL_MS = 5000;
const FINAL_STATUSES = new Set<MaterialStatus>(["digestReady", "failed"]);

const TIME = new Intl.DateTimeFormat("ru", { hour: "2-digit", minute: "2-digit" });

/**
 * Read the Material and its Chat every 5 s until the Material reaches a final state and its
 * Textbook edit is over. A call that failed or has no answer yet is read again.
 */
const shouldPoll = (res: MaterialsGetMaterialQueryResult | undefined) =>
  !res ||
  (res.status === 200 &&
    (!FINAL_STATUSES.has(res.data.status) || res.data.textbookStatus === "pending"));

/** Material Card: its Digest and the Tutor's Chat in the middle, Sources with statuses beside it. */
export function MaterialCard() {
  const { materialId = "" } = useParams();
  const [actionError, setActionError] = useState<string | null>(null);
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
  const deleteMaterial = useMaterialsDeleteMaterial();

  // An upload that stopped halfway has no file to retry: the Learner deletes the Material.
  const interrupted = material?.errorReason === UPLOAD_INTERRUPTED;
  const status = material?.status;
  // The list of «Конспекты» shows the Material's name and status: read it again with each new status,
  // so a Material just uploaded or retried is there while its Processing runs.
  useEffect(() => {
    if (status !== undefined) reload();
  }, [status, reload]);

  /** «Повторить»: the API answers with the Material back in the queue, or why it cannot. */
  const retry = async (
    request: () => Promise<MaterialsRetryMaterialMutationResult | RetrySourceMutationResult>,
  ) => {
    setActionError(null);
    try {
      const res = await request();
      if (res.status !== 200) setActionError(res.data.message);
    } catch {
      setActionError("Не удалось связаться с сервером, попробуйте ещё раз");
    }
  };

  /** Deletes the whole Material with its Digest after a confirmation. */
  const remove = async (current: Material) => {
    if (!window.confirm("Удалить материал вместе с конспектом?")) return;
    setActionError(null);
    try {
      const res = await deleteMaterial.mutateAsync({ materialId: current.id });
      if (res.status === 204) {
        // The home page picks the next lesson at once, so the removed one leaves the list first.
        queryClient.setQueryData<ProfileMaterialsListMaterialsQueryResult>(
          getProfileMaterialsListMaterialsQueryKey(current.profileId),
          (old) =>
            old?.status === 200
              ? { ...old, data: { items: old.data.items.filter((m) => m.id !== current.id) } }
              : old,
        );
        void navigate(`/profiles/${current.profileId}`);
      } else setActionError(res.data.message);
    } catch {
      setActionError("Не удалось связаться с сервером, попробуйте ещё раз");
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

  // On paper the card prints its Digest only: the rest hides, and the boxes around the Digest
  // stop being a row of columns.
  return (
    <div className="flex min-w-0 flex-[1_1_20rem] flex-wrap gap-8 print:block">
      <main className="flex min-w-0 flex-[1_1_20rem] flex-col gap-4 print:block">
        <div className="flex flex-col items-start gap-3 print:hidden">
          <Text as="h2" variant="title">
            {materialTitle(material)}
          </Text>
          <Text>Статус: {MATERIAL_STATUS[material.status]}</Text>
          {material.status === "digestReady" &&
            material.textbookStatus &&
            (material.textbookStatus === "failed" ? (
              <Banner tone="error">{TEXTBOOK_STATUS[material.textbookStatus]}</Banner>
            ) : (
              <Text>{TEXTBOOK_STATUS[material.textbookStatus]}</Text>
            ))}
          {material.status === "digestReady" && material.textbookStatus === "failed" && (
            <Button
              type="button"
              onClick={() =>
                void retry(() => retryMaterial.mutateAsync({ materialId: material.id }))
              }
            >
              Повторить
            </Button>
          )}
          {material.errorReason && <Banner tone="error">{material.errorReason}</Banner>}
          {material.status === "failed" && !interrupted && (
            <Button
              type="button"
              onClick={() =>
                void retry(() => retryMaterial.mutateAsync({ materialId: material.id }))
              }
            >
              Повторить
            </Button>
          )}
          {actionError && <Banner tone="error">{actionError}</Banner>}
          {/* The API deletes only after Processing ended (409 otherwise). */}
          {FINAL_STATUSES.has(material.status) && (
            <Button
              type="button"
              variant="outline"
              disabled={deleteMaterial.isPending}
              onClick={() => void remove(material)}
            >
              Удалить материал
            </Button>
          )}
        </div>
        {digest && (
          <DigestView
            digest={digest}
            title={materialTitle(material)}
            serbian={profile.language === "sr"}
          />
        )}
        <div className="flex flex-col gap-4 print:hidden">
          {noDigest && (
            <Text>У этого материала нет конспекта: его обработали раньше, по старой схеме.</Text>
          )}
          <section aria-label="Чат">
            {messages.length === 0 ? (
              <Text>Репетитор ещё ничего не написал.</Text>
            ) : (
              <ol className="m-0 flex list-none flex-col gap-3 p-0">
                {messages.map((m) => (
                  <li key={m.id}>
                    <strong>{m.author === "tutor" ? "Репетитор" : "Вы"}</strong>{" "}
                    <time dateTime={m.createdAt}>{TIME.format(new Date(m.createdAt))}</time>
                    <Text className="mt-1">{m.text}</Text>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      </main>
      {material.status === "digestReady" && (
        <TextbookPanel
          profileId={profile.id}
          materialId={material.id}
          serbian={profile.language === "sr"}
          // Read again once the edit is over, so its Entries are there and open.
          version={material.textbookStatus ?? ""}
        />
      )}
      <aside className="print:hidden">
        <Text as="h3" variant="subheading" className="mb-2">
          Исходники
        </Text>
        <ul className="m-0 pl-5">
          {material.sources.map((s) => (
            <li key={s.id} className="mb-2">
              {s.fileName} — {SOURCE_STATUS[s.status]}
              {s.errorReason && <Banner tone="error">{s.errorReason}</Banner>}
              {s.status === "failed" && material.status === "failed" && !interrupted && (
                <Button
                  type="button"
                  size="sm"
                  className="mt-1"
                  onClick={() => void retry(() => retrySource.mutateAsync({ sourceId: s.id }))}
                >
                  Повторить
                </Button>
              )}
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}
