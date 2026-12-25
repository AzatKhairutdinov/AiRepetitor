import { ACCEPT } from "@airepetitor/formats";
import { type ClipboardEvent, type DragEvent, type Ref, useId, useRef } from "react";
import { Banner } from "@/components/kit/banner.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { Field, FieldError, FieldLabel } from "@/components/ui/field.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Progress } from "@/components/ui/progress.tsx";
import type { WindowVoice } from "./reasons.ts";

export interface Picked {
  id: string;
  file: File;
  durationSeconds?: number;
  /** Why the file cannot be sent, shown right in the window. */
  problem?: string;
  /** From 0 to 1. */
  progress: number;
}

/**
 * idle: the Learner picks files; sending: files are on their way; failed: waits for «Повторить» or
 * «Отмена»; removed: the Material was removed elsewhere, so only «Отмена» and the cross are left.
 */
export type Phase =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "failed" | "removed"; reason: string };

/** What a phone or a tablet offers besides the files: the camera always, the voice when the device can record. */
export interface Capture {
  voice: WindowVoice | null;
}

const dropZoneClass =
  "flex flex-col gap-2 rounded-panel border border-dashed border-input bg-muted/40 p-4";
const rowClass = "flex flex-wrap items-center gap-2";
const nameClass = "min-w-0 flex-1 break-words";
const captureClass = "flex flex-col gap-2";

interface Props {
  picked: Picked[];
  title: string;
  phase: Phase;
  /** «Отмена» was pressed: nothing is sent again, and the window may always close. */
  cancelled: boolean;
  /** Why the Material could not be deleted on «Отмена». */
  cancelError: string | null;
  /** Tells the Learner why a paste added nothing. */
  notice?: string | null;
  pickerRef?: Ref<HTMLInputElement>;
  /** Set on a phone or a tablet; without it the window shows no camera and no voice control. */
  capture?: Capture;
  onPick: (files: ArrayLike<File> | null) => void;
  onVoiceStart: () => void;
  onVoiceStop: () => void;
  /** Ctrl+V or Cmd+V anywhere in the window. */
  onPaste: (e: ClipboardEvent<HTMLElement>) => void;
  onTitle: (title: string) => void;
  onRemove: (id: string) => void;
  /** The Learner swaps a file that failed the check for another one. */
  onReplace: (id: string) => void;
  onSend: () => void;
  onRetry: () => void;
  onCancel: () => void;
  /** The cross, or Escape and a click outside while no file is on its way. */
  onDismiss: () => void;
}

/** The "Загрузить материал" window: the files with a bar each, the title, the reason of a failure and the buttons. */
export function UploadWindow(props: Props) {
  const { picked, title, phase, cancelled, cancelError } = props;
  const titleId = useId();
  const sending = phase.kind === "sending" && !cancelled;
  const failed = phase.kind === "failed" && !cancelled;
  const removed = phase.kind === "removed";
  const locked = phase.kind !== "idle";
  const recording = props.capture?.voice?.kind === "recording";
  const canSend = picked.some((p) => !p.problem) && !recording;
  const photoRef = useRef<HTMLInputElement>(null);

  // Escape and a click outside happen by accident too easily to stop the files on their way.
  const keepWhileSending = (e: Event) => {
    if (sending) e.preventDefault();
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    if (!locked) props.onPick(e.dataTransfer.files);
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) props.onDismiss();
      }}
    >
      <DialogContent
        closeLabel="Закрыть"
        className="print:hidden"
        onDragOver={(e) => e.preventDefault()}
        onDrop={onDrop}
        onPaste={props.onPaste}
        onEscapeKeyDown={keepWhileSending}
        onInteractOutside={keepWhileSending}
      >
        <DialogHeader>
          <DialogTitle>Загрузить материал</DialogTitle>
          <DialogDescription>
            Выберите файлы урока или перетащите их сюда: PDF, фото, документы, аудио или видео.
          </DialogDescription>
        </DialogHeader>
        <div className={dropZoneClass}>
          <Input
            ref={props.pickerRef}
            type="file"
            multiple
            accept={ACCEPT}
            disabled={locked}
            aria-label="Выбрать файлы"
            onChange={(e) => {
              props.onPick(e.target.files);
              e.target.value = "";
            }}
          />
          {props.capture && (
            <div className={captureClass}>
              <div className={rowClass}>
                <Button
                  type="button"
                  variant="outline"
                  disabled={locked || recording}
                  onClick={() => photoRef.current?.click()}
                >
                  Снять фото
                </Button>
                {props.capture.voice && (
                  <VoiceControl
                    voice={props.capture.voice}
                    locked={locked}
                    onStart={props.onVoiceStart}
                    onStop={props.onVoiceStop}
                  />
                )}
              </div>
              <Input
                ref={photoRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                tabIndex={-1}
                aria-label="Снять фото"
                onChange={(e) => {
                  props.onPick(e.target.files);
                  e.target.value = "";
                }}
              />
              {props.capture.voice?.kind === "failed" && (
                <FieldError>{props.capture.voice.reason}</FieldError>
              )}
            </div>
          )}
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {picked.map((p) => (
              <li key={p.id} className="flex flex-col gap-1">
                <div className={rowClass}>
                  <span className={nameClass}>{p.file.name}</span>
                  {p.problem && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={locked}
                      onClick={() => props.onReplace(p.id)}
                    >
                      Загрузить другой файл
                    </Button>
                  )}
                  {!locked && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => props.onRemove(p.id)}
                      aria-label={`Убрать ${p.file.name}`}
                    >
                      Убрать
                    </Button>
                  )}
                </div>
                {p.problem ? (
                  <FieldError>{p.problem}</FieldError>
                ) : (
                  <Progress value={p.progress * 100} aria-label={`Загрузка ${p.file.name}`} />
                )}
              </li>
            ))}
          </ul>
        </div>
        <Field>
          <FieldLabel htmlFor={titleId}>Название (необязательно)</FieldLabel>
          <Input
            id={titleId}
            value={title}
            disabled={locked}
            onChange={(e) => props.onTitle(e.target.value)}
          />
        </Field>
        {(failed || removed) && <Banner tone="error">{phase.reason}</Banner>}
        {props.notice && <Banner tone="info">{props.notice}</Banner>}
        {cancelError && <Banner tone="error">{cancelError}</Banner>}
        <DialogFooter>
          {!removed &&
            (failed ? (
              <Button type="button" onClick={props.onRetry}>
                Повторить
              </Button>
            ) : (
              <Button type="button" disabled={!canSend || locked} onClick={props.onSend}>
                Отправить репетитору
              </Button>
            ))}
          <Button type="button" variant="outline" onClick={props.onCancel}>
            Отмена
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface VoiceProps {
  voice: WindowVoice;
  locked: boolean;
  onStart: () => void;
  onStop: () => void;
}

/** «Записать голос», then «Остановить запись»; after a failure the only button is «Повторить». */
function VoiceControl({ voice, locked, onStart, onStop }: VoiceProps) {
  if (voice.kind === "recording") {
    return (
      <Button type="button" onClick={onStop}>
        Остановить запись
      </Button>
    );
  }
  return (
    <Button type="button" variant="outline" disabled={locked} onClick={onStart}>
      {voice.kind === "failed" ? "Повторить" : "Записать голос"}
    </Button>
  );
}
