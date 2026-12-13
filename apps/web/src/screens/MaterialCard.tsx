import {
  materialsDeleteMaterial,
  materialsGetDigest,
  materialsGetMaterial,
  materialsListMessages,
  materialsRetryMaterial,
  retrySource,
} from "@airepetitor/contract/client";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { useProfile } from "./ProfileLayout.tsx";
import type {
  Digest,
  Material,
  MaterialStatus,
  Message,
} from "../../../../libs/contract/src/client/api.schemas.ts";
import { MATERIAL_STATUS, SOURCE_STATUS, TEXTBOOK_STATUS, materialTitle } from "../labels.ts";
import { DigestView } from "./DigestView.tsx";
import { TextbookPanel } from "./TextbookPanel.tsx";

const POLL_MS = 5000;
const FINAL_STATUSES = new Set<MaterialStatus>(["digestReady", "failed"]);

const TIME = new Intl.DateTimeFormat("ru", { hour: "2-digit", minute: "2-digit" });

/** Material Card: its Digest and the Tutor's Chat in the middle, Sources with statuses beside it. */
export function MaterialCard() {
  const { materialId = "" } = useParams();
  const [material, setMaterial] = useState<Material | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [digest, setDigest] = useState<Digest | null>(null);
  // Materials processed before one Digest per Material have none.
  const [noDigest, setNoDigest] = useState(false);
  const [missing, setMissing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  // Bumped after «Повторить» so polling starts again.
  const [round, setRound] = useState(0);
  const { reload, profile } = useProfile();
  const navigate = useNavigate();
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setMaterial(null);
    setMessages([]);
    setDigest(null);
    setNoDigest(false);
    setMissing(false);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    let digestRead = false;
    // Poll the Material and then its Chat every 5 s until the Material reaches a final state and
    // its Textbook edit is over. The Chat is read second: its last line is written before the
    // status changes.
    const load = () =>
      materialsGetMaterial(materialId)
        .then(async (res) => [res, await materialsListMessages(materialId)] as const)
        .then(([res, chat]) => {
          if (stopped) return;
          if (res.status !== 200) return setMissing(true);
          setMaterial(res.data);
          if (chat.status === 200) setMessages(chat.data.items);
          const final = FINAL_STATUSES.has(res.data.status);
          if (!final || res.data.textbookStatus === "pending") timer = setTimeout(load, POLL_MS);
          if (!final) return;
          reload();
          if (res.data.status !== "digestReady" || digestRead) return;
          digestRead = true;
          // The Digest is final once shown; the Textbook edit after it does not change it.
          return materialsGetDigest(materialId).then((d) => {
            if (stopped) return;
            if (d.status === 200) setDigest(d.data);
            else setNoDigest(true);
          });
        })
        .catch(() => {
          if (!stopped) timer = setTimeout(load, POLL_MS);
        });
    void load();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [materialId, reload, round]);

  /** «Повторить»: the API answers with the Material back in the queue, or why it cannot. */
  const retry = async (request: () => ReturnType<typeof materialsRetryMaterial>) => {
    setActionError(null);
    try {
      const res = await request();
      if (res.status === 200) {
        setMaterial(res.data);
        setRound((r) => r + 1);
      } else setActionError(res.data.message);
    } catch {
      setActionError("Не удалось связаться с сервером, попробуйте ещё раз");
    }
  };

  /** Deletes the whole Material with its Digest after a confirmation. */
  const remove = async (current: Material) => {
    if (!window.confirm("Удалить материал вместе с конспектом?")) return;
    setActionError(null);
    setDeleting(true);
    try {
      const res = await materialsDeleteMaterial(current.id);
      if (res.status === 204) {
        reload();
        void navigate(`/profiles/${current.profileId}`);
      } else setActionError(res.data.message);
    } catch {
      setActionError("Не удалось связаться с сервером, попробуйте ещё раз");
    }
    setDeleting(false);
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
            onClick={() => void retry(() => materialsRetryMaterial(material.id))}
          >
            Повторить
          </button>
        )}
        {material.errorReason && <p role="alert">{material.errorReason}</p>}
        {material.status === "failed" && (
          <button
            type="button"
            onClick={() => void retry(() => materialsRetryMaterial(material.id))}
          >
            Повторить
          </button>
        )}
        {actionError && <p role="alert">{actionError}</p>}
        {/* The API deletes only after Processing ended (409 otherwise). */}
        {FINAL_STATUSES.has(material.status) && (
          <button type="button" disabled={deleting} onClick={() => void remove(material)}>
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
                <button type="button" onClick={() => void retry(() => retrySource(s.id))}>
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
