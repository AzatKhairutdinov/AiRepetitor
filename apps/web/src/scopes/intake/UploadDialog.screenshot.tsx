import { UNSUPPORTED_FORMAT } from "@airepetitor/formats";
import { it } from "vitest";
import { page } from "vitest/browser";
import { PROFILE } from "../../screenshot/fixtures.ts";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { REASONS } from "./reasons.ts";
import { UploadDialog } from "./UploadDialog.tsx";
import { type Picked, UploadWindow } from "./UploadWindow.tsx";

const noop = () => undefined;

/** The window in the state a screenshot shows: the callbacks do nothing. */
function Window({
  ...state
}: Pick<Parameters<typeof UploadWindow>[0], "picked" | "phase" | "capture" | "notice">) {
  return (
    <UploadWindow
      {...state}
      title=""
      cancelling={false}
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
