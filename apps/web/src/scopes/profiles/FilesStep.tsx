import {
  getProfilesListProfilesQueryOptions,
  useProfilesCreateProfile,
} from "@airepetitor/contract/react-query";
import { ACCEPT } from "@airepetitor/formats";
import { useQueryClient } from "@tanstack/react-query";
import { type DragEvent, type FormEvent, useRef, useState } from "react";
import { Doodles } from "@/components/kit/doodles.tsx";
import { EntrySheet } from "@/components/kit/entry-sheet.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Text } from "@/components/ui/text.tsx";
import type { LanguageCode } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { SignOutButton } from "../auth/index.ts";
import { PickedFiles, REASONS, type useUploadFiles } from "../intake/index.ts";
import { Example } from "./Example.tsx";
import { EXAMPLE_LESSONS } from "./exampleLessons.ts";

type Upload = ReturnType<typeof useUploadFiles>;

interface Props {
  upload: Upload;
  language: LanguageCode;
  /** The lesson of an earlier sending, which a new one replaces. */
  materialId?: string;
  onBack: () => void;
  /** The lesson is made and its files are about to go. */
  onMaterial: (materialId: string) => Promise<void>;
  /** All files are on the server. */
  onSent: (materialId: string) => void;
}

/**
 * «Добавьте первый урок», step 2 of 2: one field for the files, then their sending. «Посмотреть
 * пример» shows the example in its place; the step stays, with what it holds.
 */
export function FilesStep({ upload, language, materialId, onBack, onMaterial, onSent }: Props) {
  const [example, setExample] = useState(false);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [failed, setFailed] = useState(false);
  // The sending that stopped: «Повторить» goes on from the step that failed.
  const session = useRef<ReturnType<Upload["session"]>>(undefined);
  const picker = useRef<HTMLInputElement>(null);
  const createProfile = useProfilesCreateProfile();
  const queryClient = useQueryClient();

  /** Other files make another sending, so the one that stopped is left. */
  function forget() {
    session.current = undefined;
    setProblem(undefined);
    setFailed(false);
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

  function fail(reason: string) {
    setProblem(reason);
    setFailed(true);
    setSending(false);
  }

  /** The profile of the language, made on the first upload. */
  async function profileOf() {
    const find = async () => {
      const options = getProfilesListProfilesQueryOptions();
      const res = await queryClient.fetchQuery({ ...options, staleTime: 0 });
      return res.status === 200
        ? res.data.items.find((p) => p.language === language)?.id
        : undefined;
    };
    const known = await find();
    if (known) return { id: known };
    const made = await createProfile.mutateAsync({ data: { language } });
    if (made.status === 201) return { id: made.data.id };
    // 409: another tab made it meanwhile.
    const other = made.status === 409 ? await find() : undefined;
    return other ? { id: other } : { reason: made.data.message };
  }

  async function send() {
    let outcome;
    if (session.current) outcome = await session.current.retry();
    else {
      const profile = await profileOf();
      if (profile.id === undefined) return fail(profile.reason);
      // The lesson of a sending that stopped goes first. One the server took stays: it is sent.
      if (materialId && !(await upload.removeUnfinished(materialId))) return onSent(materialId);
      const { files, skipped } = upload.batch();
      session.current = upload.session(profile.id, onMaterial);
      outcome = await session.current.start(files, undefined, skipped);
    }
    if (outcome.kind === "done") onSent(outcome.materialId);
    else if (outcome.kind === "failed") fail(outcome.reason);
    else if (outcome.kind === "removed") {
      session.current = undefined;
      fail(REASONS.lessonRemoved);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (sending) return;
    if (upload.batch().files.length === 0) return setProblem("Добавьте хотя бы один файл");
    setSending(true);
    setProblem(undefined);
    try {
      await send();
    } catch {
      fail(REASONS.start);
    }
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    add(e.dataTransfer.files);
  };

  const lesson = EXAMPLE_LESSONS[language];
  if (example && lesson)
    return <Example lesson={lesson} language={language} onClose={() => setExample(false)} />;

  return (
    <EntrySheet
      title="Добавьте первый урок"
      step={{ n: 2, of: 2, onBack: sending ? undefined : onBack }}
      // The key: the example stands in the same place of the page, with doodles of its own.
      doodles={<Doodles key="files" screen="files" place="entry" />}
      action={failed ? "Повторить" : "Подготовить урок"}
      busy={sending}
      problem={problem}
      onSubmit={(e) => void submit(e)}
      below={
        <div className="flex flex-col items-center gap-2">
          {/* While the files go, the step stays on screen: it opens the wait step at the end. */}
          {lesson && !sending && (
            <div className="flex flex-wrap items-center justify-center">
              <Text as="span" variant="muted">
                Нет под рукой?
              </Text>
              <Button type="button" variant="link" size="inline" onClick={() => setExample(true)}>
                Посмотреть пример
              </Button>
            </div>
          )}
          <SignOutButton variant="link" />
        </div>
      }
    >
      {/* A file dropped on the list joins it too, and the browser does not open it. */}
      <div className="flex flex-col gap-2" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
        <Button
          type="button"
          variant="drop"
          size="drop"
          disabled={sending}
          onClick={() => picker.current?.click()}
        >
          <Text as="span" variant="heading">
            Выберите файлы
          </Text>
          <span>или перетащите их сюда</span>
          <Text as="span" variant="muted" className="mt-2">
            Запись, фото, PDF. Можно всё сразу
          </Text>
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
        <PickedFiles
          picked={upload.picked}
          link
          locked={sending}
          bars={sending || failed}
          onRemove={remove}
          onReplace={(id) => {
            remove(id);
            picker.current?.click();
          }}
        />
      </div>
    </EntrySheet>
  );
}
