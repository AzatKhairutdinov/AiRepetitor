import { ACCEPT } from "@airepetitor/formats";
import { type DragEvent, type Ref, useId } from "react";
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

export interface Picked {
  id: string;
  file: File;
  durationSeconds?: number;
  /** Why the file cannot be sent, shown right in the window. */
  problem?: string;
  /** From 0 to 1. */
  progress: number;
}

/** idle: the Learner picks files; sending: files are on their way; failed: waits for «Повторить» or «Отмена». */
export type Phase = { kind: "idle" } | { kind: "sending" } | { kind: "failed"; reason: string };

const dropZoneClass =
  "flex flex-col gap-2 rounded-lg border border-dashed border-input bg-muted/40 p-4";
const rowClass = "flex flex-wrap items-center gap-2";
const nameClass = "min-w-0 flex-1 break-words";

interface Props {
  picked: Picked[];
  title: string;
  phase: Phase;
  cancelling: boolean;
  /** Why the Material could not be deleted on «Отмена». */
  cancelError: string | null;
  pickerRef?: Ref<HTMLInputElement>;
  onPick: (files: FileList | null) => void;
  onTitle: (title: string) => void;
  onRemove: (id: string) => void;
  /** The Learner swaps a file that failed the check for another one. */
  onReplace: (id: string) => void;
  onSend: () => void;
  onRetry: () => void;
  onCancel: () => void;
  /** Escape or the cross. */
  onDismiss: () => void;
}

/** The "Загрузить материал" window: the files with a bar each, the title, the reason of a failure and the buttons. */
export function UploadWindow(props: Props) {
  const { picked, title, phase, cancelling, cancelError } = props;
  const titleId = useId();
  const sending = phase.kind === "sending";
  const locked = phase.kind !== "idle";
  const canSend = picked.some((p) => !p.problem);

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    if (!locked) props.onPick(e.dataTransfer.files);
  };

  return (
    <Dialog
      open
      // Escape or the cross closes it, but not while the files are on their way.
      onOpenChange={(open) => {
        if (!open && !sending && !cancelling) props.onDismiss();
      }}
    >
      <DialogContent
        closeLabel="Закрыть"
        className="print:hidden"
        onDragOver={(e) => e.preventDefault()}
        onDrop={onDrop}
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
        {phase.kind === "failed" && (
          <Banner tone="error" className="box-border">
            {phase.reason}
          </Banner>
        )}
        {cancelError && (
          <Banner tone="error" className="box-border">
            {cancelError}
          </Banner>
        )}
        <DialogFooter>
          {phase.kind === "failed" ? (
            <Button type="button" onClick={props.onRetry}>
              Повторить
            </Button>
          ) : (
            <Button type="button" disabled={!canSend || sending} onClick={props.onSend}>
              Отправить репетитору
            </Button>
          )}
          <Button type="button" variant="outline" disabled={cancelling} onClick={props.onCancel}>
            Отмена
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
