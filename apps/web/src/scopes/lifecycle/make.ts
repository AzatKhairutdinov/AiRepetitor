import type { Made } from "./pdf.worker.ts";
import PdfWorker from "./pdf.worker.ts?worker";
import type { Sheet } from "./sheet.ts";

/** How long the browser may take to read the file after the click that saves it. */
const SAVE_MS = 60_000;

function inWorker(sheet: Sheet): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const worker = new PdfWorker();
    const fail = (reason: string) => {
      worker.terminate();
      reject(new Error(reason));
    };
    worker.onerror = () => fail("The worker did not start");
    worker.onmessage = ({ data }: MessageEvent<Made>) => {
      if ("error" in data) return fail(data.error);
      worker.terminate();
      resolve(data.blob);
    };
    worker.postMessage(sheet);
  });
}

/** For a browser where the library fails in a worker. The page stands still while it works. */
async function onPage(sheet: Sheet): Promise<Blob> {
  // The busy text is on screen before the page stops.
  await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
  const [{ render }, { loadAssets }] = await Promise.all([
    import("./render.ts"),
    import("./assets.ts"),
  ]);
  return render(sheet, await loadAssets());
}

/** Makes the PDF of a sheet on this device and saves it under its name. */
export async function makeFile(sheet: Sheet): Promise<void> {
  const url = URL.createObjectURL(await inWorker(sheet).catch(() => onPage(sheet)));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${sheet.title}.pdf`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), SAVE_MS);
}
