import { getTutorClassesListLessonsQueryKey } from "@airepetitor/contract/react-query";
import { ACCEPT } from "@airepetitor/formats";
import { useQueryClient } from "@tanstack/react-query";
import { type DragEvent, type FormEvent, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { Button } from "@/components/ui/button.tsx";
import { Field, FieldError, FieldLabel } from "@/components/ui/field.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Text } from "@/components/ui/text.tsx";
import type { Classroom } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { PickedFiles, REASONS, useUploadFiles } from "../intake/index.ts";
import { Failure } from "./Failure.tsx";

/**
 * «Новый урок»: «Тема» and all the files in one field. The lesson goes into the Tutor's notebook of
 * the class, and its page opens when the files are sent.
 */
export function NewLesson({ classroom }: { classroom: Classroom }) {
  const upload = useUploadFiles();
  const [title, setTitle] = useState("");
  const [asked, setAsked] = useState(false);
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState<string>();
  // The sending that stopped: «Повторить» goes on from the step that failed.
  const session = useRef<ReturnType<typeof upload.session>>(undefined);
  const lesson = useRef<string>(undefined);
  const picker = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const noTitle = asked && !title.trim();
  const noFile = asked && upload.picked.length === 0;

  /** Other files make another sending, so the one that stopped is left. */
  function forget() {
    session.current = undefined;
    setFailed(undefined);
  }

  function add(files: FileList | null) {
    if (sending || !files?.length) return;
    forget();
    void upload.add(files);
  }

  function remove(id: string) {
    forget();
    upload.remove(id);
  }

  async function open(lessonId: string) {
    await queryClient.invalidateQueries({
      queryKey: getTutorClassesListLessonsQueryKey(classroom.id),
    });
    void navigate(`/tutor/classes/${classroom.id}/lessons/${lessonId}`);
  }

  async function send() {
    let outcome;
    if (session.current) outcome = await session.current.retry();
    else {
      // The lesson of a sending that stopped goes first. One the server took stays: it is sent.
      const left = lesson.current;
      if (left && !(await upload.removeUnfinished(left))) return open(left);
      const { files, skipped } = upload.batch();
      session.current = upload.session(classroom.profileId, async (id) => {
        lesson.current = id;
      });
      outcome = await session.current.start(files, title.trim(), skipped);
    }
    if (outcome.kind === "done") return open(outcome.materialId);
    if (outcome.kind === "removed") {
      session.current = undefined;
      lesson.current = undefined;
      setFailed(REASONS.lessonRemoved);
    } else if (outcome.kind === "failed") setFailed(outcome.reason);
    setSending(false);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setAsked(true);
    if (sending || !title.trim() || upload.batch().files.length === 0) return;
    setSending(true);
    setFailed(undefined);
    try {
      await send();
    } catch {
      setFailed(REASONS.start);
      setSending(false);
    }
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    add(e.dataTransfer.files);
  };

  return (
    // A file dropped on the form joins its list, and the browser does not open it.
    <form
      noValidate
      className="flex flex-col items-start gap-4"
      onSubmit={(e) => void submit(e)}
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDrop}
    >
      <Text as="h2" variant="heading">
        Новый урок
      </Text>
      <Field className="self-stretch">
        <FieldLabel htmlFor="lesson-topic">Тема</FieldLabel>
        <Input
          id="lesson-topic"
          variant="entry"
          maxLength={200}
          placeholder="Что я сделал сегодня"
          aria-invalid={noTitle}
          disabled={sending}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        {noTitle && <FieldError>Впишите тему</FieldError>}
      </Field>
      <div className="self-stretch">
        <PickedFiles
          picked={upload.picked}
          link
          locked={sending}
          bars={sending || failed !== undefined}
          onRemove={remove}
          onReplace={(id) => {
            remove(id);
            picker.current?.click();
          }}
        />
      </div>
      <Button
        type="button"
        variant="link"
        size="flush"
        disabled={sending}
        onClick={() => picker.current?.click()}
      >
        {upload.picked.length > 0 ? "Добавить ещё файл" : "Выбрать запись, фото или PDF"}
      </Button>
      <Input
        ref={picker}
        type="file"
        multiple
        accept={ACCEPT}
        className="hidden"
        tabIndex={-1}
        aria-label="Выбрать файлы"
        onChange={(e) => {
          add(e.target.files);
          e.target.value = "";
        }}
      />
      {noFile && <FieldError>Выберите хотя бы один файл</FieldError>}
      {failed !== undefined && <Failure reason={failed} />}
      <Button type="submit" disabled={sending}>
        {failed === undefined ? "Подготовить урок" : "Повторить"}
      </Button>
    </form>
  );
}
