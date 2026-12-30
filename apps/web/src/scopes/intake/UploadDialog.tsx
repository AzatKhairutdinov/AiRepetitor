import { type ClipboardEvent, useEffect, useRef, useState } from "react";
import { useVoiceRecorder } from "@/shared/voice/useVoiceRecorder.ts";
import { clipboardOf, readPaste } from "./paste.ts";
import { detectCapture } from "./capture.ts";
import { REASONS, windowVoice } from "./reasons.ts";
import type { Outcome, createUploadSession } from "./upload.ts";
import { type Capture, type Phase, UploadWindow } from "./UploadWindow.tsx";
import { useUploadFiles } from "./useUploadFiles.ts";

interface Props {
  profileId: string;
  onClose: () => void;
  onUploaded: (materialId: string) => void;
}

/** Pick or drop files, optionally name the Material, send it to the Tutor with progress, retry and cancel. */
export function UploadDialog({ profileId, onClose, onUploaded }: Props) {
  const upload = useUploadFiles();
  const { picked } = upload;
  const [title, setTitle] = useState("");
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [cancelled, setCancelled] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const session = useRef<ReturnType<typeof createUploadSession>>(undefined);
  // False once the window is gone: an answer that comes later opens and closes nothing.
  const shown = useRef(true);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);

  async function add(files: ArrayLike<File> | null) {
    if (!files) return;
    setNotice(null);
    await upload.add(files);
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

  // The Learner swaps a file that failed the check for another one.
  const replace = (id: string) => {
    upload.remove(id);
    picker.current?.click();
  };

  async function run(step: "start" | "retry") {
    setPhase({ kind: "sending" });
    let outcome: Outcome;
    if (step === "retry") {
      outcome = await session.current!.retry();
    } else {
      const { files, skipped } = upload.batch();
      session.current = upload.session(profileId);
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
      onRemove={upload.remove}
      onReplace={replace}
      onSend={() => void run("start")}
      onRetry={() => void run("retry")}
      onCancel={() => void cancel()}
      // Once the files were sent the Material may exist, so closing the window cancels it.
      onDismiss={() => (phase.kind === "idle" ? onClose() : void cancel())}
    />
  );
}
