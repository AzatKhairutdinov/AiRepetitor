import {
  useMaterialsConfirmUpload,
  useMaterialsDeleteMaterial,
  useMaterialsSignUpload,
  useProfileMaterialsCreateMaterial,
} from "@airepetitor/contract/react-query";
import { checkFile } from "@airepetitor/formats";
import { useQueryClient } from "@tanstack/react-query";
import { type ClipboardEvent, useCallback, useEffect, useRef, useState } from "react";
import { useVoiceRecorder } from "@/shared/voice/useVoiceRecorder.ts";
import { dropFromLessons } from "./lessonList.ts";
import { clipboardOf, readPaste } from "./paste.ts";
import { detectCapture } from "./capture.ts";
import { REASONS, windowVoice } from "./reasons.ts";
import {
  AlreadyAccepted,
  ApiReason,
  MaterialRemoved,
  type Outcome,
  type Outgoing,
  type Sender,
  type UploadApi,
  createUploadSession,
  loadSender,
  mediaDuration,
} from "./upload.ts";
import { type Capture, type Phase, type Picked, UploadWindow } from "./UploadWindow.tsx";

interface Props {
  profileId: string;
  onClose: () => void;
  onUploaded: (materialId: string) => void;
}

/** Pick or drop files, optionally name the Material, send it to the Tutor with progress, retry and cancel. */
export function UploadDialog({ profileId, onClose, onUploaded }: Props) {
  const [picked, setPicked] = useState<Picked[]>([]);
  const [title, setTitle] = useState("");
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [cancelled, setCancelled] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const nextId = useRef(0);
  const session = useRef<ReturnType<typeof createUploadSession>>(undefined);
  const sender = useRef<Promise<Sender>>(undefined);
  const createMaterial = useProfileMaterialsCreateMaterial();
  const confirmUpload = useMaterialsConfirmUpload();
  const deleteMaterial = useMaterialsDeleteMaterial();
  const signUpload = useMaterialsSignUpload();
  const queryClient = useQueryClient();
  // False once the window is gone: an answer that comes later opens and closes nothing.
  const shown = useRef(true);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);

  // Uppy loads when the window opens, not with the main code; a failed load is tried again on the next call.
  const load = useCallback(() => {
    sender.current ??= loadSender((id, fraction) =>
      setPicked((current) => current.map((p) => (p.id === id ? { ...p, progress: fraction } : p))),
    ).catch((e: unknown) => {
      sender.current = undefined;
      throw e;
    });
    return sender.current;
  }, []);
  useEffect(() => {
    load().catch(() => undefined);
  }, [load]);

  async function add(files: ArrayLike<File> | null) {
    if (!files) return;
    setNotice(null);
    const next = await Promise.all(
      Array.from(files).map(async (file): Promise<Picked> => {
        const durationSeconds = await mediaDuration(file);
        const verdict = checkFile({
          fileName: file.name,
          mimeType: file.type,
          size: file.size,
          durationSeconds,
        });
        return {
          id: `file-${nextId.current++}`,
          file,
          ...(durationSeconds === undefined ? {} : { durationSeconds }),
          ...(verdict.ok ? {} : { problem: verdict.reason }),
          progress: 0,
        };
      }),
    );
    setPicked((current) => [...current, ...next]);
  }

  // A voice recording joins the list like a file the Learner picked.
  const voice = useVoiceRecorder((file) => void add([file]));
  const [support] = useState(detectCapture);
  const capture: Capture | undefined = support.photo
    ? { voice: support.voice ? windowVoice(voice.state) : null }
    : undefined;

  // A file is always taken. Text is taken outside the text fields; in "Название" it stays a normal paste.
  function paste(e: ClipboardEvent<HTMLElement>) {
    if (phase.kind !== "idle") return;
    const target = e.target as HTMLElement;
    const pasted = readPaste(clipboardOf(e.clipboardData), {
      inField: target.matches("input, textarea") || target.isContentEditable,
      taken: new Set(picked.map((p) => p.file.name)),
      now: new Date(),
    });
    if (pasted.kind === "none") return;
    e.preventDefault();
    if (pasted.kind === "link") setNotice(REASONS.link);
    else void add(pasted.files);
  }

  const remove = (id: string) => setPicked((current) => current.filter((p) => p.id !== id));
  // The Learner swaps a file that failed the check for another one.
  const replace = (id: string) => {
    remove(id);
    picker.current?.click();
  };
  const sendable = picked.filter((p) => !p.problem);

  const api: UploadApi = {
    async createMaterial(sources, name, skipped) {
      const created = await createMaterial.mutateAsync({
        profileId,
        data: {
          ...(name ? { title: name } : {}),
          sources,
          ...(skipped.length > 0 ? { skipped } : {}),
        },
      });
      if (created.status !== 201) throw new ApiReason(created.data.message);
      const { material, uploads } = created.data;
      return { id: material.id, uploads };
    },
    async signUpload(materialId, sourceId, call) {
      const signed = await signUpload.mutateAsync({ materialId, sourceId, data: call });
      if (signed.status !== 200) throw new ApiReason(signed.data.message);
      return signed.data;
    },
    async confirm(materialId) {
      const confirmed = await confirmUpload.mutateAsync({ materialId });
      if (confirmed.status === 404) {
        dropFromLessons(queryClient, profileId, materialId);
        throw new MaterialRemoved(confirmed.data.message);
      }
      if (confirmed.status !== 200) throw new ApiReason(confirmed.data.message);
      return confirmed.data.status;
    },
    async deleteMaterial(materialId) {
      const deleted = await deleteMaterial.mutateAsync({ materialId });
      if (deleted.status === 409) throw new AlreadyAccepted(deleted.data.message);
      // A Material that is gone already is as good as deleted.
      if (deleted.status !== 204 && deleted.status !== 404) throw new Error(deleted.data.message);
      // Here, not where the window closes: the removal may end after the window is gone.
      dropFromLessons(queryClient, profileId, materialId);
    },
  };

  async function run(step: "start" | "retry") {
    setPhase({ kind: "sending" });
    let outcome: Outcome;
    if (step === "retry") {
      outcome = await session.current!.retry();
    } else {
      session.current = createUploadSession(api, load);
      const files = sendable.map(({ id, file, durationSeconds }): Outgoing => ({
        id,
        file,
        source: {
          fileName: file.name,
          mimeType: file.type,
          size: file.size,
          ...(durationSeconds === undefined ? {} : { durationSeconds }),
        },
      }));
      // A file with a problem is left out, and the Chat tells the Learner which and why.
      const skipped = picked.flatMap((p) =>
        p.problem ? [{ fileName: p.file.name, reason: p.problem }] : [],
      );
      outcome = await session.current.start(files, title.trim() || undefined, skipped);
    }
    if (outcome.kind === "done") onUploaded(outcome.materialId);
    else if (outcome.kind === "failed") setPhase({ kind: "failed", reason: outcome.reason });
    else if (outcome.kind === "removed") setPhase({ kind: "removed", reason: REASONS.removed });
  }

  async function cancel() {
    // «Отмена» once more only closes the window: the removal goes on by itself, and one is enough.
    // A Material removed elsewhere leaves nothing to remove.
    if (cancelled || phase.kind === "removed") return onClose();
    setCancelled(true);
    let outcome;
    try {
      outcome = await session.current?.cancel();
    } catch {
      setCancelError(REASONS.cancel);
      return;
    }
    if (!shown.current) return;
    if (outcome?.kind === "done") onUploaded(outcome.materialId);
    else onClose();
  }

  return (
    <UploadWindow
      picked={picked}
      title={title}
      phase={phase}
      cancelled={cancelled}
      cancelError={cancelError}
      notice={notice}
      pickerRef={picker}
      {...(capture ? { capture } : {})}
      onPick={(files) => void add(files)}
      onVoiceStart={() => void voice.start()}
      onVoiceStop={() => void voice.stop()}
      onPaste={paste}
      onTitle={setTitle}
      onRemove={remove}
      onReplace={replace}
      onSend={() => void run("start")}
      onRetry={() => void run("retry")}
      onCancel={() => void cancel()}
      // Once the files were sent the Material may exist, so closing the window cancels it.
      onDismiss={() => (phase.kind === "idle" ? onClose() : void cancel())}
    />
  );
}
