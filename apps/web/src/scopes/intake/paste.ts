/** What the Learner pasted: files to add, a link that is not loaded yet, or nothing the window takes. */
export type Pasted = { kind: "files"; files: File[] } | { kind: "link" } | { kind: "none" };

/** The parts of a paste event that the reader needs. */
export interface Clipboard {
  files: File[];
  text: string;
}

const TEXT_NAME = "Вставленный текст";
const SCREENSHOT_NAME = "Скриншот";

const IMAGE_EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/heic": "heic",
  "image/heif": "heif",
};

/** Reads the files and the text of a paste event. The files come first: `files`, else the file `items`. */
export function clipboardOf(data: DataTransfer | null): Clipboard {
  if (!data) return { files: [], text: "" };
  let files = [...data.files];
  if (files.length === 0) {
    files = [...data.items]
      .filter((item) => item.kind === "file")
      .flatMap((item) => item.getAsFile() ?? []);
  }
  return { files, text: data.getData("text/plain") };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** «Скриншот 16.12.2026 08.45.30.png»: no colon, so the name is safe on every system. */
function screenshotName(type: string, now: Date) {
  const date = `${pad(now.getDate())}.${pad(now.getMonth() + 1)}.${now.getFullYear()}`;
  const time = `${pad(now.getHours())}.${pad(now.getMinutes())}.${pad(now.getSeconds())}`;
  return `${SCREENSHOT_NAME} ${date} ${time}.${IMAGE_EXTENSIONS[type] ?? "png"}`;
}

/** A browser gives a pasted screenshot no name, or a general one such as «image.png». */
function isUnnamedImage(file: File) {
  return file.type.startsWith("image/") && (file.name === "" || /^image\.\w+$/i.test(file.name));
}

/** The first free name «Вставленный текст.txt», «Вставленный текст 2.txt», «Вставленный текст 3.txt»... */
function textName(taken: ReadonlySet<string>) {
  let name = `${TEXT_NAME}.txt`;
  for (let n = 2; taken.has(name); n++) name = `${TEXT_NAME} ${n}.txt`;
  return name;
}

/** One web address and nothing else. */
function isLinkOnly(text: string) {
  return /^https?:\/\/\S+$/i.test(text.trim());
}

/**
 * Decides what a paste adds to the window. A file or an image is always taken. Text is taken only when
 * the Learner pastes outside a text field (`inField` false): in a field it stays a normal text paste.
 * `taken` holds the names in the list, so a second pasted text gets a number.
 */
export function readPaste(
  clipboard: Clipboard,
  options: { inField: boolean; taken: ReadonlySet<string>; now: Date },
): Pasted {
  if (clipboard.files.length > 0) {
    const files = clipboard.files.map((file) =>
      isUnnamedImage(file)
        ? new File([file], screenshotName(file.type, options.now), { type: file.type })
        : file,
    );
    return { kind: "files", files };
  }
  if (options.inField || clipboard.text.trim() === "") return { kind: "none" };
  if (isLinkOnly(clipboard.text)) return { kind: "link" };
  const file = new File([clipboard.text], textName(options.taken), { type: "text/plain" });
  return { kind: "files", files: [file] };
}
