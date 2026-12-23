import { describe, expect, it, vi } from "vitest";
import type { MaterialStatus } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { REASONS } from "./reasons.ts";
import {
  AlreadyAccepted,
  ApiReason,
  MaterialRemoved,
  type Outgoing,
  type Sender,
  type UploadApi,
  createUploadSession,
} from "./upload.ts";

const UPLOADS = [
  {
    sourceId: "s1",
    url: "https://storage/a",
    headers: { "Content-Type": "application/pdf" },
    multipart: true,
  },
];
const FILES: Outgoing[] = [
  {
    id: "file-0",
    file: new File(["x"], "a.pdf", { type: "application/pdf" }),
    source: { fileName: "a.pdf", mimeType: "application/pdf", size: 1 },
  },
];

/** A sender that fails the files it is told to fail, then succeeds. */
function fakeSender(failures: string[][] = []): Sender {
  const queue = [...failures];
  return {
    send: vi.fn(async () => queue.shift() ?? []),
    retry: vi.fn(async () => queue.shift() ?? []),
    cancel: vi.fn(),
  };
}

/** What the server answers to a confirm while a file is not stored in full. */
const incomplete = () => new ApiReason("Файл a.pdf не загрузился до конца");

/** The confirm of a Material whose file did not arrive. */
const refuses = () =>
  vi.fn<UploadApi["confirm"]>(async () => {
    throw incomplete();
  });

function fakeApi(over: Partial<UploadApi> = {}): UploadApi {
  return {
    createMaterial: vi.fn(async () => ({ id: "m1", uploads: UPLOADS })),
    signUpload: vi.fn(async () => ({ url: "https://storage/signed", headers: {} })),
    confirm: vi.fn(async (): Promise<MaterialStatus> => "queued"),
    deleteMaterial: vi.fn(async () => undefined),
    ...over,
  };
}

describe("upload session", () => {
  it("makes the Material, sends the files to its uploads, then confirms", async () => {
    const api = fakeApi();
    const sender = fakeSender();
    const outcome = await createUploadSession(api, async () => sender).start(FILES, "Урок");
    expect(outcome).toEqual({ kind: "done", materialId: "m1" });
    expect(api.createMaterial).toHaveBeenCalledWith([FILES[0]!.source], "Урок", []);
    expect(sender.send).toHaveBeenCalledWith(
      [{ id: "file-0", file: FILES[0]!.file }],
      UPLOADS,
      expect.any(Function),
    );
    expect(api.confirm).toHaveBeenCalledWith("m1");
  });

  it("gives the sender a signer that asks the API for a source of the Material it made", async () => {
    const api = fakeApi();
    const sender = fakeSender();
    await createUploadSession(api, async () => sender).start(FILES);

    const sign = vi.mocked(sender.send).mock.calls[0]![2];
    await sign("s1", { operation: "listParts", uploadId: "u1" });
    expect(api.signUpload).toHaveBeenCalledWith("m1", "s1", {
      operation: "listParts",
      uploadId: "u1",
    });
  });

  it("retries the files on the Material that exists and makes no second one", async () => {
    const confirm = vi
      .fn<UploadApi["confirm"]>()
      .mockRejectedValueOnce(incomplete())
      .mockResolvedValue("queued");
    const api = fakeApi({ confirm });
    const sender = fakeSender([["file-0"]]);
    const session = createUploadSession(api, async () => sender);

    // The window keeps its own reason, not the one of the server.
    expect(await session.start(FILES)).toEqual({ kind: "failed", reason: REASONS.upload });

    expect(await session.retry()).toEqual({ kind: "done", materialId: "m1" });
    expect(api.createMaterial).toHaveBeenCalledTimes(1);
    expect(sender.send).toHaveBeenCalledTimes(1);
    expect(sender.retry).toHaveBeenCalledTimes(1);
  });

  it("takes a file reported as failed as sent when the server accepts the Material", async () => {
    const api = fakeApi();
    const sender = fakeSender([["file-0"]]);
    const outcome = await createUploadSession(api, async () => sender).start(FILES);
    expect(outcome).toEqual({ kind: "done", materialId: "m1" });
    expect(api.confirm).toHaveBeenCalledWith("m1");
    expect(sender.retry).not.toHaveBeenCalled();
  });

  it.each([
    { sent: "every file", failures: [] },
    { sent: "a file reported as failed", failures: [["file-0"]] },
  ])(
    "ends as removed when the server has no Material at the confirm after $sent",
    async ({ failures }) => {
      const confirm = vi.fn(async (): Promise<MaterialStatus> => {
        throw new MaterialRemoved();
      });
      const session = createUploadSession(fakeApi({ confirm }), async () => fakeSender(failures));

      expect(await session.start(FILES)).toEqual({ kind: "removed" });
    },
  );

  it("goes on from the confirm step without sending the files again", async () => {
    const confirm = vi
      .fn<UploadApi["confirm"]>()
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValue("queued");
    const api = fakeApi({ confirm });
    const sender = fakeSender();
    const session = createUploadSession(api, async () => sender);

    expect(await session.start(FILES)).toEqual({ kind: "failed", reason: REASONS.confirm });
    expect(await session.retry()).toEqual({ kind: "done", materialId: "m1" });
    expect(sender.send).toHaveBeenCalledTimes(1);
    expect(sender.retry).not.toHaveBeenCalled();
  });

  it("sends the skipped files with the reason of each when it makes the Material", async () => {
    const api = fakeApi();
    const skipped = [{ fileName: "архив.zip", reason: "Этот формат пока не поддерживается" }];
    const outcome = await createUploadSession(api, async () => fakeSender()).start(
      FILES,
      undefined,
      skipped,
    );
    expect(outcome).toEqual({ kind: "done", materialId: "m1" });
    expect(api.createMaterial).toHaveBeenCalledWith([FILES[0]!.source], undefined, skipped);
  });

  it("shows the reason of the API when it explains a failure", async () => {
    const api = fakeApi({
      createMaterial: vi.fn(async () => {
        throw new ApiReason("Файл слишком большой");
      }),
    });
    const outcome = await createUploadSession(api, async () => fakeSender()).start(FILES);
    expect(outcome).toEqual({ kind: "failed", reason: "Файл слишком большой" });
  });

  it("makes the Material again on retry when the first call failed", async () => {
    const createMaterial = vi
      .fn<UploadApi["createMaterial"]>()
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValue({ id: "m1", uploads: UPLOADS });
    const session = createUploadSession(fakeApi({ createMaterial }), async () => fakeSender());
    expect(await session.start(FILES)).toEqual({ kind: "failed", reason: REASONS.start });
    expect(await session.retry()).toEqual({ kind: "done", materialId: "m1" });
  });

  it("asks to retry when the upload library does not load, then loads it again", async () => {
    const sender = fakeSender();
    const load = vi
      .fn<() => Promise<Sender>>()
      .mockRejectedValueOnce(new Error("chunk"))
      .mockResolvedValue(sender);
    const session = createUploadSession(fakeApi(), load);
    expect(await session.start(FILES)).toEqual({ kind: "failed", reason: REASONS.library });
    expect(await session.retry()).toEqual({ kind: "done", materialId: "m1" });
  });

  describe("cancel", () => {
    it("stops the files and deletes the Material that was made", async () => {
      const api = fakeApi({ confirm: refuses() });
      const sender = fakeSender([["file-0"]]);
      const session = createUploadSession(api, async () => sender);
      await session.start(FILES);

      await session.cancel();
      expect(sender.cancel).toHaveBeenCalled();
      expect(api.deleteMaterial).toHaveBeenCalledWith("m1");
    });

    it("deletes the Material that is still being made when the Learner cancels", async () => {
      let finish!: (made: { id: string; uploads: typeof UPLOADS }) => void;
      const api = fakeApi({
        createMaterial: vi.fn(
          () =>
            new Promise<{ id: string; uploads: typeof UPLOADS }>((resolve) => (finish = resolve)),
        ),
      });
      const sender = fakeSender();
      const session = createUploadSession(api, async () => sender);
      const running = session.start(FILES);

      const cancelling = session.cancel();
      finish({ id: "m1", uploads: UPLOADS });
      await cancelling;

      expect(await running).toEqual({ kind: "cancelled" });
      expect(api.deleteMaterial).toHaveBeenCalledWith("m1");
      expect(sender.send).not.toHaveBeenCalled();
    });

    it("deletes nothing when no Material was made", async () => {
      const api = fakeApi();
      await createUploadSession(api, async () => fakeSender()).cancel();
      expect(api.deleteMaterial).not.toHaveBeenCalled();
    });

    it("does not confirm a Material after the Learner cancelled while the files were sent", async () => {
      let release!: (failed: string[]) => void;
      const sender: Sender = {
        send: vi.fn(() => new Promise<string[]>((resolve) => (release = resolve))),
        retry: vi.fn(),
        cancel: vi.fn(),
      };
      const api = fakeApi();
      const session = createUploadSession(api, async () => sender);
      const running = session.start(FILES);
      await vi.waitFor(() => expect(sender.send).toHaveBeenCalled());

      const cancelling = session.cancel();
      release([]);
      await cancelling;

      expect(await running).toEqual({ kind: "cancelled" });
      expect(api.confirm).not.toHaveBeenCalled();
      expect(api.deleteMaterial).toHaveBeenCalledWith("m1");
    });

    /** A session whose confirm is on its way; the test gives the answer. */
    async function confirmingSession(failures: string[][] = []) {
      let answer!: (status: MaterialStatus) => void;
      let refuse!: (error: Error) => void;
      const api = fakeApi({
        confirm: vi.fn(
          () =>
            new Promise<MaterialStatus>((resolve, reject) => {
              answer = resolve;
              refuse = reject;
            }),
        ),
      });
      const session = createUploadSession(api, async () => fakeSender(failures));
      const running = session.start(FILES);
      await vi.waitFor(() => expect(api.confirm).toHaveBeenCalled());
      return { api, session, running, answer, refuse };
    }

    it.each([
      { sent: "every file", failures: [] },
      { sent: "a file reported as failed", failures: [["file-0"]] },
    ])(
      "waits for the confirm after $sent, and keeps the Material that the server accepts",
      async ({ failures }) => {
        const { api, session, running, answer } = await confirmingSession(failures);

        const cancelling = session.cancel();
        answer("queued");

        expect(await cancelling).toEqual({ kind: "done", materialId: "m1" });
        // Only `cancel` says what to open.
        expect(await running).toEqual({ kind: "cancelled" });
        expect(api.deleteMaterial).not.toHaveBeenCalled();
      },
    );

    it("deletes the Material when the confirm on its way fails, and reports no failure", async () => {
      const { api, session, running, refuse } = await confirmingSession();

      const cancelling = session.cancel();
      refuse(incomplete());

      expect(await cancelling).toEqual({ kind: "cancelled" });
      expect(await running).toEqual({ kind: "cancelled" });
      expect(api.deleteMaterial).toHaveBeenCalledWith("m1");
    });

    it("deletes the Material when the confirm on its way says it failed", async () => {
      const { api, session, answer } = await confirmingSession();

      const cancelling = session.cancel();
      answer("failed");

      expect(await cancelling).toEqual({ kind: "cancelled" });
      expect(api.deleteMaterial).toHaveBeenCalledWith("m1");
    });

    it("keeps the Material when the server refuses the delete because it has the files", async () => {
      // The answer to confirm was lost, though the server took the files.
      const api = fakeApi({
        confirm: refuses(),
        deleteMaterial: vi.fn(async () => {
          throw new AlreadyAccepted();
        }),
      });
      const session = createUploadSession(api, async () => fakeSender());
      await session.start(FILES);

      expect(await session.cancel()).toEqual({ kind: "done", materialId: "m1" });
    });

    it("keeps the Material to delete when the delete fails, and deletes it on the next cancel", async () => {
      const deleteMaterial = vi
        .fn<UploadApi["deleteMaterial"]>()
        .mockRejectedValueOnce(new Error("network"))
        .mockResolvedValue(undefined);
      const api = fakeApi({ confirm: refuses(), deleteMaterial });
      const session = createUploadSession(api, async () => fakeSender([["file-0"]]));
      await session.start(FILES);

      await expect(session.cancel()).rejects.toThrow("network");
      await session.cancel();
      expect(deleteMaterial).toHaveBeenCalledTimes(2);
    });
  });
});
