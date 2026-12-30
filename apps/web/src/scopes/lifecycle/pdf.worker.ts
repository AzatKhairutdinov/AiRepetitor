// Makes one file off the thread of the page, so the page keeps working while a long file is made.
import { loadAssets } from "./assets.ts";
import { render } from "./render.ts";
import type { Sheet } from "./sheet.ts";

export type Made = { blob: Blob } | { error: string };

addEventListener("message", async ({ data }: MessageEvent<Sheet>) => {
  try {
    postMessage({ blob: await render(data, await loadAssets()) } satisfies Made);
  } catch (error) {
    postMessage({ error: String(error) } satisfies Made);
  }
});
