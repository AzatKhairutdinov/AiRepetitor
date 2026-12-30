// The page of every file: A4, white paper, the logo and the name of the notebook on the first page,
// a number on each page, and one look for each kind of text. It runs in a Web Worker and on the page.
import pdfMake from "pdfmake/build/pdfmake.js";
import logo from "@/components/kit/logo-main.svg?raw";
import { PRODUCT_NAME } from "@/lib/product.ts";
import { SECOND_FONT, inFonts } from "./fonts.ts";
import type { Look, Sheet } from "./sheet.ts";

/** What render.ts cannot load by itself: the fonts, and the tokens of the app with its colours. */
export interface Assets {
  regular: Uint8Array;
  semibold: Uint8Array;
  bold: Uint8Array;
  /** Noto Sans, for the signs that Onest does not have. */
  second: Uint8Array;
  tokens: string;
}

/**
 * A colour of the app as paper takes it, because a PDF knows no oklch: the light value of a token in
 * sRGB, and a see-through one as it looks on white.
 */
export function paperColour(tokens: string, name: string): string {
  // The first block of the file holds the light values.
  const match = new RegExp(
    `${name}:\\s*oklch\\(([\\d.]+) ([\\d.]+) ([\\d.]+)(?: / ([\\d.]+)%)?\\)`,
  ).exec(tokens.replace(/\/\*[\s\S]*?\*\//g, ""));
  if (!match) throw new Error(`No colour ${name} in the tokens`);
  const [lightness = 0, chroma = 0, hue = 0] = match.slice(1, 4).map(Number);
  const alpha = match[4] === undefined ? 1 : Number(match[4]) / 100;
  const a = chroma * Math.cos((hue * Math.PI) / 180);
  const b = chroma * Math.sin((hue * Math.PI) / 180);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const channels = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((linear) => {
    const c = Math.min(1, Math.max(0, linear));
    const srgb = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
    return Math.round((alpha * srgb + 1 - alpha) * 255)
      .toString(16)
      .padStart(2, "0");
  });
  return `#${channels.join("")}`;
}

/** One font family with the weight of the text and of its bold. */
const family = (normal: string, bold: string) => ({
  normal,
  bold,
  italics: normal,
  bolditalics: bold,
});

export function createPdf({ title, notebook, content }: Sheet, assets: Assets) {
  const [ink, mute, brand, changed, marker, rule] = [
    "--ink",
    "--mute",
    "--brand",
    "--changed",
    "--marker",
    "--line",
  ].map((name) => paperColour(assets.tokens, name));
  const semibold = "OnestSemiBold";
  pdfMake.addVirtualFileSystem({
    "Onest-Regular.ttf": { data: assets.regular },
    "Onest-SemiBold.ttf": { data: assets.semibold },
    "Onest-Bold.ttf": { data: assets.bold },
    "NotoSans-Regular.ttf": { data: assets.second },
  });
  pdfMake.setFonts({
    Onest: family("Onest-Regular.ttf", "Onest-Bold.ttf"),
    [semibold]: family("Onest-SemiBold.ttf", "Onest-Bold.ttf"),
    [SECOND_FONT]: family("NotoSans-Regular.ttf", "NotoSans-Regular.ttf"),
  });
  // The lines of a table are thin and grey, like the lines of the page: a file saves ink.
  pdfMake.addTableLayouts({
    thinLines: {
      hLineWidth: (i, node) => (i === 0 || i === node.table.body.length ? 0 : 0.5),
      vLineWidth: () => 0,
      hLineColor: () => rule!,
      paddingLeft: (i) => (i === 0 ? 0 : 8),
      paddingRight: (i, node) => (i === node.table.widths.length - 1 ? 0 : 8),
    },
  });
  return pdfMake.createPdf({
    pageSize: "A4",
    pageMargins: [48, 48, 48, 56],
    info: { title },
    language: "ru",
    displayTitle: true,
    defaultStyle: { font: "Onest", fontSize: 10.5, lineHeight: 1.15, color: ink },
    styles: {
      brand: { font: semibold, fontSize: 15 },
      part: { font: semibold, fontSize: 20, margin: [0, 16, 0, 8] },
      section: { font: semibold, fontSize: 15, margin: [0, 16, 0, 0] },
      topic: { font: semibold, fontSize: 13, background: marker, margin: [0, 12, 0, 6] },
      rule: { font: semibold, fontSize: 11.5, margin: [0, 8, 0, 4] },
      label: { bold: true },
      study: { color: brand },
      word: { font: semibold, color: brand },
      grey: { color: mute },
      changed: { bold: true, color: changed },
    } satisfies Record<Look | "brand", object>,
    content: [
      {
        columns: [
          { svg: logo, width: 32 },
          {
            stack: [
              { text: PRODUCT_NAME, style: "brand" },
              ...inFonts([{ text: notebook, style: "grey" }], assets.regular, assets.second),
            ],
            width: "*",
          },
        ],
        columnGap: 8,
      },
      ...inFonts(content, assets.regular, assets.second),
    ],
    footer: (page: number) => ({
      text: String(page),
      style: "grey",
      alignment: "center",
      fontSize: 9,
      margin: [0, 24, 0, 0],
    }),
  });
}

export const render = (sheet: Sheet, assets: Assets): Promise<Blob> =>
  createPdf(sheet, assets).getBlob();
