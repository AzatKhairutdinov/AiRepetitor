import {
  useMaterialsConfirmUpload,
  useProfileMaterialsCreateMaterial,
} from "@airepetitor/contract/react-query";
import { ACCEPT, checkFile } from "@airepetitor/formats";
import { type DragEvent, useId, useState } from "react";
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
import { mediaDuration, startParts, uploadFile } from "./upload.ts";

interface Picked {
  file: File;
  durationSeconds?: number;
  /** Why the file cannot be sent, shown right in the window. */
  problem?: string;
  progress: number;
}

interface Props {
  profileId: string;
  onClose: () => void;
  onUploaded: (materialId: string) => void;
}

/** Drop files, optionally name the Material, send it to the Tutor. */
export function UploadDialog({ profileId, onClose, onUploaded }: Props) {
  const [picked, setPicked] = useState<Picked[]>([]);
  const [title, setTitle] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const titleId = useId();
  const createMaterial = useProfileMaterialsCreateMaterial();
  const confirmUpload = useMaterialsConfirmUpload();

  async function add(files: FileList | null) {
    if (!files) return;
    const next = await Promise.all(
      [...files].map(async (file): Promise<Picked> => {
        const durationSeconds = await mediaDuration(file);
        const verdict = checkFile({
          fileName: file.name,
          mimeType: file.type,
          size: file.size,
          durationSeconds,
        });
        return {
          file,
          ...(durationSeconds === undefined ? {} : { durationSeconds }),
          ...(verdict.ok ? {} : { problem: verdict.reason }),
          progress: 0,
        };
      }),
    );
    setPicked((current) => [...current, ...next]);
  }

  const remove = (index: number) => setPicked((current) => current.filter((_, i) => i !== index));
  const ready = picked.length > 0 && picked.every((p) => !p.problem);

  async function send() {
    setSending(true);
    setError(null);
    try {
      const created = await createMaterial.mutateAsync({
        profileId,
        data: {
          ...(title.trim() ? { title: title.trim() } : {}),
          sources: picked.map((p) => ({
            fileName: p.file.name,
            mimeType: p.file.type,
            size: p.file.size,
            ...(p.durationSeconds === undefined ? {} : { durationSeconds: p.durationSeconds }),
          })),
        },
      });
      if (created.status !== 201) throw new Error(created.data.message);
      const { material, uploads } = created.data;
      await Promise.all(
        uploads.map((upload, i) =>
          uploadFile({
            file: picked[i]!.file,
            start: () => startParts(material.id, upload.sourceId),
            onProgress: (fraction) =>
              setPicked((current) =>
                current.map((p, j) => (j === i ? { ...p, progress: fraction } : p)),
              ),
          }),
        ),
      );
      const confirmed = await confirmUpload.mutateAsync({ materialId: material.id });
      if (confirmed.status !== 200) throw new Error(confirmed.data.message);
      onUploaded(material.id);
    } catch (e) {
      setError(
        e instanceof Error && e.message !== "network" ? e.message : "Не удалось загрузить файлы",
      );
      setSending(false);
    }
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    if (!sending) void add(e.dataTransfer.files);
  };

  return (
    <Dialog
      open
      // Escape or the cross closes it, but not while the files are on their way.
      onOpenChange={(open) => {
        if (!open && !sending) onClose();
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
            Перетащите сюда файлы урока: PDF, фото, документы, аудио или видео.
          </DialogDescription>
        </DialogHeader>
        <Input
          type="file"
          multiple
          accept={ACCEPT}
          disabled={sending}
          onChange={(e) => {
            void add(e.target.files);
            e.target.value = "";
          }}
        />
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {picked.map((p, i) => (
            <li key={`${p.file.name}-${i}`} className="flex flex-wrap items-center gap-2">
              <span>{p.file.name}</span>
              {p.problem ? (
                <FieldError>— {p.problem}</FieldError>
              ) : (
                sending && (
                  <Progress
                    value={p.progress * 100}
                    aria-label={`Загрузка ${p.file.name}`}
                    className="w-32"
                  />
                )
              )}
              {!sending && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => remove(i)}
                  aria-label={`Убрать ${p.file.name}`}
                >
                  ×
                </Button>
              )}
            </li>
          ))}
        </ul>
        <Field>
          <FieldLabel htmlFor={titleId}>Название (необязательно)</FieldLabel>
          <Input
            id={titleId}
            value={title}
            disabled={sending}
            onChange={(e) => setTitle(e.target.value)}
          />
        </Field>
        {error && <Banner tone="error">{error}</Banner>}
        <DialogFooter>
          <Button type="button" disabled={!ready || sending} onClick={() => void send()}>
            Отправить репетитору
          </Button>
          <Button type="button" variant="outline" disabled={sending} onClick={onClose}>
            Отмена
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
