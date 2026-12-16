import { describe, expect, it } from "vitest";
import { checkFile, kindOf } from "./index.ts";

describe("kindOf for webm", () => {
  it("treats a webm file with an audio type as audio", () => {
    expect(kindOf("Запись голоса.webm", "audio/webm")).toBe("audio");
    expect(kindOf("Запись голоса.webm", "audio/webm;codecs=opus")).toBe("audio");
    expect(kindOf("Запись голоса.WEBM", "Audio/WebM")).toBe("audio");
  });

  it("treats a webm file with a video type as video", () => {
    expect(kindOf("урок.webm", "video/webm")).toBe("video");
  });

  it("keeps a webm file without a type as video", () => {
    expect(kindOf("урок.webm", "")).toBe("video");
  });

  it("still rejects a webm file with a type of another kind", () => {
    expect(kindOf("урок.webm", "image/png")).toBeNull();
  });

  it("does not make audio of another extension from an audio type", () => {
    expect(kindOf("фото.jpg", "audio/webm")).toBeNull();
  });
});

describe("checkFile for a voice recording", () => {
  it("accepts a webm recording as audio", () => {
    expect(
      checkFile({ fileName: "Запись голоса.webm", mimeType: "audio/webm", size: 1000 }),
    ).toEqual({ ok: true, kind: "audio" });
  });

  it("applies the media length limit to it", () => {
    const verdict = checkFile({
      fileName: "Запись голоса.webm",
      mimeType: "audio/webm",
      size: 1000,
      durationSeconds: 3 * 60 * 60,
    });
    expect(verdict.ok).toBe(false);
  });
});
