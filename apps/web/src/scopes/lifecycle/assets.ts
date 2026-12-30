// The files that the page of a PDF needs, from the app itself. The fonts are the static TTF files of
// Onest beside this file (OFL.txt): the font of the screens is a variable one, which pdfmake cannot
// set at a weight.
import tokens from "@/styles/tokens.css?raw";
import bold from "./Onest-Bold.ttf?url";
import regular from "./Onest-Regular.ttf?url";
import semibold from "./Onest-SemiBold.ttf?url";
import type { Assets } from "./render.ts";

async function font(url: string): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`A font answered ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

export async function loadAssets(): Promise<Assets> {
  const [a, b, c] = await Promise.all([font(regular), font(semibold), font(bold)]);
  return { regular: a, semibold: b, bold: c, tokens };
}
