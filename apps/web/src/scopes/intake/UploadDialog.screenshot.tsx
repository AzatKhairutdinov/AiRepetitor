import {
  getProfileMaterialsListMaterialsQueryKey,
  useProfileMaterialsListMaterials,
} from "@airepetitor/contract/react-query";
import { UNSUPPORTED_FORMAT } from "@airepetitor/formats";
import { useState } from "react";
import { expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { MATERIAL, MATERIAL_ID, MATERIAL_LIST, PROFILE } from "../../screenshot/fixtures.ts";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { REASONS } from "./reasons.ts";
import { UploadDialog } from "./UploadDialog.tsx";
import { UploadWindow } from "./UploadWindow.tsx";
import type { Picked } from "./useUploadFiles.ts";

const noop = () => undefined;

/** The window in the state a screenshot shows: the callbacks do nothing. */
function Window({
  ...state
}: Pick<Parameters<typeof UploadWindow>[0], "picked" | "phase" | "capture" | "notice">) {
  return (
    <UploadWindow
      {...state}
      title=""
      cancelled={false}
      cancelError={null}
      onPick={noop}
      onVoiceStart={noop}
      onVoiceStop={noop}
      onPaste={noop}
      onTitle={noop}
      onRemove={noop}
      onReplace={noop}
      onSend={noop}
      onRetry={noop}
      onCancel={noop}
      onDismiss={noop}
    />
  );
}

const file = (name: string, progress: number, problem?: string): Picked => ({
  id: name,
  file: new File([], name),
  progress,
  ...(problem ? { problem } : {}),
});

const GOOD = [file("Урок 5.pdf", 1), file("Запись урока.mp3", 0.45), file("Доска.jpg", 0)];

it("shows the empty upload window", async () => {
  show(<UploadDialog profileId={PROFILE.id} onClose={noop} onUploaded={noop} />, {
    seed: () => undefined,
  });
  // The window opens over the page, outside the screen: it is the picture.
  await matchScreen("upload-dialog", page.getByRole("dialog"));
});

it("shows a bar for each file while they are sent", async () => {
  show(<Window picked={GOOD} phase={{ kind: "sending" }} />, { seed: () => undefined });
  await matchScreen("upload-dialog-progress", page.getByRole("dialog"));
});

it("keeps a rejected file in the list with its reason and the other files ready", async () => {
  show(
    <Window
      picked={[file("Урок 5.pdf", 0), file("Архив.exe", 0, UNSUPPORTED_FORMAT)]}
      phase={{ kind: "idle" }}
    />,
    { seed: () => undefined },
  );
  await matchScreen("upload-dialog-rejected", page.getByRole("dialog"));
});

it("shows one reason and «Повторить» when the files could not be sent", async () => {
  show(
    <Window
      picked={[file("Урок 5.pdf", 1), file("Запись урока.mp3", 0.45)]}
      phase={{ kind: "failed", reason: REASONS.upload }}
    />,
    { seed: () => undefined },
  );
  await matchScreen("upload-dialog-error", page.getByRole("dialog"));
});

it("shows «Снять фото» and «Записать голос» on a phone", async () => {
  show(
    <Window
      picked={[file("Доска.jpg", 0)]}
      phase={{ kind: "idle" }}
      capture={{ voice: { kind: "idle" } }}
    />,
    { seed: () => undefined },
  );
  await matchScreen("upload-dialog-phone", page.getByRole("dialog"));
});

it("shows the reason and one «Повторить» when the microphone is refused", async () => {
  show(
    <Window
      picked={[]}
      phase={{ kind: "idle" }}
      capture={{ voice: { kind: "failed", reason: REASONS.microphone } }}
    />,
    { seed: () => undefined },
  );
  await matchScreen("upload-dialog-microphone", page.getByRole("dialog"));
});

it("shows a pasted text as a file of the list", async () => {
  show(
    <Window
      picked={[file("Урок 5.pdf", 0), file("Вставленный текст.txt", 0)]}
      phase={{ kind: "idle" }}
    />,
    { seed: () => undefined },
  );
  await matchScreen("upload-dialog-pasted-text", page.getByRole("dialog"));
});

it("tells that links are not loaded yet when the Learner pastes only a link", async () => {
  show(<Window picked={[]} phase={{ kind: "idle" }} notice={REASONS.link} />, {
    seed: () => undefined,
  });
  await matchScreen("upload-dialog-link", page.getByRole("dialog"));
});

/** The upload window as its callers hold it: a close takes it off the page, the lessons stay. */
function Caller({
  onClose,
  onUploaded,
}: {
  onClose: () => void;
  onUploaded: (id: string) => void;
}) {
  const [open, setOpen] = useState(true);
  const list = useProfileMaterialsListMaterials(PROFILE.id);
  const lessons = list.data?.status === 200 ? list.data.data.items : [];
  return (
    <>
      <p>Уроков: {lessons.length}</p>
      {open && (
        <UploadDialog
          profileId={PROFILE.id}
          onClose={() => {
            onClose();
            setOpen(false);
          }}
          onUploaded={onUploaded}
        />
      )}
    </>
  );
}

/**
 * Sends one file to a storage that never answers, so the file stays on its way. Each removal waits for
 * the status the test answers it with. With `removedElsewhere` the storage takes the file, and the
 * server no longer has the Material at the confirm.
 */
async function sendOneFile({ removedElsewhere = false } = {}) {
  const onClose = vi.fn();
  const onUploaded = vi.fn();
  show(<Caller onClose={onClose} onUploaded={onUploaded} />, {
    seed: (put) =>
      put(getProfileMaterialsListMaterialsQueryKey(PROFILE.id), {
        items: [MATERIAL_LIST.items[0]],
      }),
  });
  const sent: string[] = [];
  vi.stubGlobal(
    "XMLHttpRequest",
    class extends XMLHttpRequest {
      override send() {
        sent.push("file");
        if (!removedElsewhere) return;
        setTimeout(() => {
          Object.defineProperties(this, { readyState: { value: 4 }, status: { value: 200 } });
          this.getResponseHeader = () => '"etag"';
          this.onload?.(new ProgressEvent("load"));
        });
      }
    },
  );
  const removals: ((status: number) => Response)[] = [];
  let lessons = [MATERIAL_LIST.items[0]];
  vi.stubGlobal("fetch", (url: RequestInfo | URL, init?: RequestInit) => {
    // The window reads the list again after it changes a Material.
    if (init?.method === "GET") return Promise.resolve(Response.json({ items: lessons }));
    if (String(url).endsWith("/uploaded")) {
      lessons = [];
      return Promise.resolve(Response.json({ message: "Не найдено" }, { status: 404 }));
    }
    if (init?.method === "POST") {
      const upload = { sourceId: "s1", url: "https://storage.test/a", headers: {} };
      return Promise.resolve(
        Response.json(
          { material: MATERIAL, uploads: [{ ...upload, multipart: false }] },
          { status: 201 },
        ),
      );
    }
    return new Promise<Response>((resolve) =>
      removals.push((status) => {
        if (status === 204) lessons = [];
        const response =
          status === 204
            ? new Response(null, { status })
            : Response.json({ message: "Отказ" }, { status });
        resolve(response);
        return response;
      }),
    );
  });
  await userEvent.upload(
    page.getByLabelText("Выбрать файлы"),
    new File(["x"], "a.pdf", { type: "application/pdf" }),
  );
  await page.getByRole("button", { name: "Отправить репетитору" }).click();
  await expect.poll(() => sent.length, { timeout: 5000 }).toBe(1);
  return { removals, onClose, onUploaded };
}

const cross = () => page.getByRole("button", { name: "Закрыть" });
const cancelButton = () => page.getByRole("button", { name: "Отмена" });

it("keeps sending on Escape and a click outside, and closes after a refused removal", async () => {
  const { removals, onClose } = await sendOneFile();
  const dialog = page.getByRole("dialog");

  // Either of them as «Отмена» would make the cross below the second press, which closes at once.
  await userEvent.keyboard("{Escape}");
  await userEvent.click(document.querySelector('[data-slot="dialog-overlay"]')!, {
    position: { x: 5, y: 5 },
  });
  await cross().click();
  await expect.poll(() => removals.length).toBe(1);
  await expect.element(dialog).toBeVisible();

  removals[0]!(500);
  await expect.element(page.getByText(REASONS.cancel)).toBeVisible();
  expect(page.getByRole("button", { name: "Повторить" }).elements()).toHaveLength(0);
  await expect.element(page.getByRole("button", { name: "Отправить репетитору" })).toBeDisabled();

  await cancelButton().click();
  await expect.element(dialog).not.toBeInTheDocument();
  expect(onClose).toHaveBeenCalledOnce();
  expect(removals).toHaveLength(1);
});

it("closes while the removal waits, and drops the lesson when it succeeds later", async () => {
  const { removals, onClose, onUploaded } = await sendOneFile();

  await cancelButton().click();
  await expect.poll(() => removals.length).toBe(1);
  await cross().click();
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  await expect.element(page.getByText("Уроков: 1")).toBeVisible();

  removals[0]!(204);
  await expect.element(page.getByText("Уроков: 0")).toBeVisible();
  expect(onClose).toHaveBeenCalledOnce();
  expect(onUploaded).not.toHaveBeenCalled();
});

it("opens the material when the server refuses the removal of accepted files", async () => {
  const { removals, onUploaded } = await sendOneFile();

  await cancelButton().click();
  await expect.poll(() => removals.length).toBe(1);
  removals[0]!(409);

  await expect.poll(() => onUploaded.mock.calls).toEqual([[MATERIAL_ID]]);
});

it("opens nothing when that refusal comes after the window is closed", async () => {
  const { removals, onUploaded } = await sendOneFile();

  await cancelButton().click();
  await expect.poll(() => removals.length).toBe(1);
  await cancelButton().click();
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  const refusal = removals[0]!(409);

  // The answer is read, then one turn of the event loop passes it through to the window.
  await expect.poll(() => refusal.bodyUsed).toBe(true);
  await new Promise((resolve) => setTimeout(resolve));
  expect(onUploaded).not.toHaveBeenCalled();
});

it.each([
  { way: "«Отмена»", button: cancelButton },
  { way: "the cross", button: cross },
])("says that the material removed elsewhere is gone, and closes by $way", async ({ button }) => {
  const { removals, onClose, onUploaded } = await sendOneFile({ removedElsewhere: true });
  const dialog = page.getByRole("dialog");

  await expect.element(page.getByText(REASONS.removed)).toBeVisible();
  await expect.element(page.getByText("Уроков: 0")).toBeVisible();
  // Only «Отмена» and the cross are left to press.
  const enabled = dialog
    .getByRole("button")
    .elements()
    .filter((e) => !e.matches(":disabled"));
  expect(enabled).toHaveLength(2);
  await expect.element(cancelButton()).toBeEnabled();
  await expect.element(cross()).toBeEnabled();

  await button().click();
  await expect.element(dialog).not.toBeInTheDocument();
  expect(onClose).toHaveBeenCalledOnce();
  expect(removals).toHaveLength(0);
  expect(onUploaded).not.toHaveBeenCalled();
});
