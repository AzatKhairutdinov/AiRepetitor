// The files that the page of a PDF needs, from the app itself. The fonts are the static TTF files of
// Onest beside this file (OFL.txt): the font of the screens is a variable one, which pdfmake cannot
// set at a weight. Noto Sans (NotoSans-OFL.txt) has the signs that Onest does not have.
import tokens from "@/styles/tokens.css?raw";
import second from "./NotoSans-Regular.ttf?url";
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
  const [a, b, c, d] = await Promise.all([regular, semibold, bold, second].map(font));
  return { regular: a!, semibold: b!, bold: c!, second: d!, tokens };
}
