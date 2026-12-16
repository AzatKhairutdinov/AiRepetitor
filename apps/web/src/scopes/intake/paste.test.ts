import { describe, expect, it } from "vitest";
import { type Clipboard, readPaste } from "./paste.ts";

const NOW = new Date(2026, 11, 16, 8, 45, 30);
const read = (clipboard: Partial<Clipboard>, over: { inField?: boolean; taken?: string[] } = {}) =>
  readPaste(
    { files: [], text: "", ...clipboard },
    { inField: over.inField ?? false, taken: new Set(over.taken), now: NOW },
  );

describe("paste reader", () => {
  it("takes a pasted file as it is", () => {
    const pdf = new File(["x"], "Урок.pdf", { type: "application/pdf" });
    expect(read({ files: [pdf] })).toEqual({ kind: "files", files: [pdf] });
  });

  it("names a screenshot without a name with the date and the time", () => {
    const shot = new File(["x"], "image.png", { type: "image/png" });
    const pasted = read({ files: [shot] });
    if (pasted.kind !== "files") throw new Error("expected files");
    expect(pasted.files.map((f) => f.name)).toEqual(["Скриншот 16.12.2026 08.45.30.png"]);
    expect(pasted.files[0]!.type).toBe("image/png");
    expect(pasted.files[0]!.size).toBe(1);
  });

  it("names an image with an empty name by its type", () => {
    const pasted = read({ files: [new File(["x"], "", { type: "image/jpeg" })] });
    if (pasted.kind !== "files") throw new Error("expected files");
    expect(pasted.files[0]!.name).toBe("Скриншот 16.12.2026 08.45.30.jpg");
  });

  it("keeps the name of an image that has one", () => {
    const photo = new File(["x"], "Доска.jpg", { type: "image/jpeg" });
    expect(read({ files: [photo] })).toEqual({ kind: "files", files: [photo] });
  });

  it("makes a text file of pasted text", async () => {
    const pasted = read({ text: "Конспект урока" });
    if (pasted.kind !== "files") throw new Error("expected files");
    const [file] = pasted.files;
    expect(file!.name).toBe("Вставленный текст.txt");
    expect(file!.type).toBe("text/plain");
    expect(await file!.text()).toBe("Конспект урока");
  });

  it("numbers the second pasted text and takes the first free number", () => {
    const name = (taken: string[]) => {
      const pasted = read({ text: "ещё" }, { taken });
      if (pasted.kind !== "files") throw new Error("expected files");
      return pasted.files[0]!.name;
    };
    expect(name(["Вставленный текст.txt"])).toBe("Вставленный текст 2.txt");
    expect(name(["Вставленный текст.txt", "Вставленный текст 2.txt"])).toBe(
      "Вставленный текст 3.txt",
    );
    expect(name(["Вставленный текст 2.txt"])).toBe("Вставленный текст.txt");
  });

  it("adds nothing for one web link and says so", () => {
    expect(read({ text: "https://example.com/урок?a=1" })).toEqual({ kind: "link" });
    expect(read({ text: "  http://example.com\n" })).toEqual({ kind: "link" });
  });

  it("takes text that holds a link among other words", () => {
    expect(read({ text: "Смотри https://example.com" }).kind).toBe("files");
    expect(read({ text: "https://example.com\nhttps://example.org" }).kind).toBe("files");
  });

  it("does nothing for an empty paste", () => {
    expect(read({})).toEqual({ kind: "none" });
    expect(read({ text: " \n\t" })).toEqual({ kind: "none" });
  });

  it("leaves text pasted into a field to the field", () => {
    expect(read({ text: "Урок 5" }, { inField: true })).toEqual({ kind: "none" });
    expect(read({ text: "https://example.com" }, { inField: true })).toEqual({ kind: "none" });
  });

  it("still takes a file pasted into a field", () => {
    const pdf = new File(["x"], "Урок.pdf", { type: "application/pdf" });
    expect(read({ files: [pdf], text: "Урок.pdf" }, { inField: true })).toEqual({
      kind: "files",
      files: [pdf],
    });
  });
});
