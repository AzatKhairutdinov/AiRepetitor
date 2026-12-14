import {
  type MaterialsGetMaterialQueryResult,
  type MaterialsRetryMaterialMutationResult,
  type RetrySourceMutationResult,
  getMaterialsListMessagesQueryKey,
  useMaterialsDeleteMaterial,
  useMaterialsGetDigest,
  useMaterialsGetMaterial,
  useMaterialsListMessages,
  useMaterialsRetryMaterial,
  useRetrySource,
} from "@airepetitor/contract/react-query";
import { keepPreviousData } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { useProfile } from "./ProfileLayout.tsx";
import type { Material, MaterialStatus } from "../../../../libs/contract/src/client/api.schemas.ts";
import { MATERIAL_STATUS, SOURCE_STATUS, TEXTBOOK_STATUS, materialTitle } from "../labels.ts";
import { DigestView } from "./DigestView.tsx";
import { TextbookPanel } from "./TextbookPanel.tsx";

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

  const final = material ? FINAL_STATUSES.has(material.status) : false;
  // The menu lists show the Material's name and status: read them once Processing ended.
  useEffect(() => {
    if (final) reload();
  }, [final, reload]);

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
      if (res.status === 204) void navigate(`/profiles/${current.profileId}`);
      else setActionError(res.data.message);
    } catch {
      setActionError("Не удалось связаться с сервером, попробуйте ещё раз");
    }
  };

  if (missing) return <main>Материал не найден.</main>;
  if (!material) return <main>Загрузка…</main>;

  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: "2rem", flex: "1 1 20rem", minWidth: 0 }}>
      <main style={{ flex: "1 1 20rem", minWidth: 0 }}>
        <h2>{materialTitle(material)}</h2>
        <p>Статус: {MATERIAL_STATUS[material.status]}</p>
        {material.status === "digestReady" && material.textbookStatus && (
          <p role={material.textbookStatus === "failed" ? "alert" : undefined}>
            {TEXTBOOK_STATUS[material.textbookStatus]}
          </p>
        )}
        {material.status === "digestReady" && material.textbookStatus === "failed" && (
          <button
            type="button"
            onClick={() => void retry(() => retryMaterial.mutateAsync({ materialId: material.id }))}
          >
            Повторить
          </button>
        )}
        {material.errorReason && <p role="alert">{material.errorReason}</p>}
        {material.status === "failed" && (
          <button
            type="button"
            onClick={() => void retry(() => retryMaterial.mutateAsync({ materialId: material.id }))}
          >
            Повторить
          </button>
        )}
        {actionError && <p role="alert">{actionError}</p>}
        {/* The API deletes only after Processing ended (409 otherwise). */}
        {FINAL_STATUSES.has(material.status) && (
          <button
            type="button"
            disabled={deleteMaterial.isPending}
            onClick={() => void remove(material)}
          >
            Удалить материал
          </button>
        )}
        {digest && (
          <DigestView
            digest={digest}
            title={materialTitle(material)}
            serbian={profile.language === "sr"}
          />
        )}
        {noDigest && (
          <p>У этого материала нет конспекта: его обработали раньше, по старой схеме.</p>
        )}
        <section aria-label="Чат">
          {messages.length === 0 ? (
            <p>Репетитор ещё ничего не написал.</p>
          ) : (
            <ol style={{ listStyle: "none", padding: 0 }}>
              {messages.map((m) => (
                <li key={m.id} style={{ marginBottom: "0.75rem" }}>
                  <strong>{m.author === "tutor" ? "Репетитор" : "Вы"}</strong>{" "}
                  <time dateTime={m.createdAt}>{TIME.format(new Date(m.createdAt))}</time>
                  <p style={{ margin: "0.25rem 0 0" }}>{m.text}</p>
                </li>
              ))}
            </ol>
          )}
        </section>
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
      <aside>
        <h3>Исходники</h3>
        <ul>
          {material.sources.map((s) => (
            <li key={s.id}>
              {s.fileName} — {SOURCE_STATUS[s.status]}
              {s.errorReason && <div role="alert">{s.errorReason}</div>}
              {s.status === "failed" && material.status === "failed" && (
                <button
                  type="button"
                  onClick={() => void retry(() => retrySource.mutateAsync({ sourceId: s.id }))}
                >
                  Повторить
                </button>
              )}
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}
