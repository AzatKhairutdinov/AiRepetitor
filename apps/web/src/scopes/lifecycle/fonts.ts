// Onest draws the files. It has no sign for most of the phonetic transcription and for some marks, so
// each text is cut into runs: Noto Sans draws what Onest lacks, and a sign that neither font has is
// written with other signs or left out. A file shows no empty box.
import type { Block, Run } from "./sheet.ts";

/** The name of the second font in a file. */
export const SECOND_FONT = "NotoSans";

/** What says the same as a sign that Onest lacks: a model may write any of them. */
const SAME: Record<string, string> = {
  "‐": "-",
  "‑": "-",
  "↔": "←→",
  "⇔": "←→",
  "⇒": "→",
  "✔": "✓",
  "✗": "×",
  "✘": "×",
  "➔": "→",
  "➜": "→",
  "∅": "Ø",
};

/** A letter with its marks, e.g. a vowel with the sign of a nasal sound. */
const LETTER = /\P{M}\p{M}*|\p{M}+/gu;

type Has = (sign: string) => boolean;

/** Which signs a TTF file can draw, by the formats 4 and 12 of its `cmap` table. */
function signsOf(font: Uint8Array): Has {
  const view = new DataView(font.buffer, font.byteOffset, font.byteLength);
  const u16 = (at: number) => view.getUint16(at);
  const u32 = (at: number) => view.getUint32(at);
  // A header of 12 bytes, then 16 for each table. 0x636d6170 is «cmap».
  let cmap = 12;
  while (u32(cmap) !== 0x636d6170) cmap += 16;
  cmap = u32(cmap + 8);
  const codes = new Set<number>();
  for (let i = 0; i < u16(cmap + 2); i++) {
    const at = cmap + u32(cmap + 8 + i * 8);
    if (u16(at) === 4) {
      // Segments of codes, each with the glyphs in a list or at a fixed distance from the code.
      const size = u16(at + 6);
      for (let s = 0; s < size; s += 2) {
        const end = u16(at + 14 + s);
        const start = u16(at + 16 + size + s);
        const delta = u16(at + 16 + 2 * size + s);
        const rangeAt = at + 16 + 3 * size + s;
        const range = u16(rangeAt);
        for (let code = start; code <= end && code < 0xffff; code++) {
          const glyph = range ? u16(rangeAt + range + 2 * (code - start)) : (code + delta) & 0xffff;
          if (glyph) codes.add(code);
        }
      }
    } else if (u16(at) === 12) {
      for (let g = 0; g < u32(at + 12); g++)
        for (let code = u32(at + 16 + g * 12); code <= u32(at + 20 + g * 12); code++)
          codes.add(code);
    }
  }
  return (sign) => codes.has(sign.codePointAt(0)!);
}

/** A text as parts, each drawn by one of the two fonts. */
function split(text: string, first: Has, second: Has): { text: string; other: boolean }[] {
  const parts = [{ text: "", other: false }];
  const add = (sign: string, other: boolean) => {
    const last = parts.at(-1)!;
    if (last.other === other) last.text += sign;
    else parts.push({ text: sign, other });
  };
  for (const [letter] of text.normalize("NFC").matchAll(LETTER)) {
    const signs = [...letter]
      .flatMap((sign) => [...(first(sign) ? sign : (SAME[sign] ?? sign))])
      .filter((sign) => first(sign) || second(sign));
    // A letter and its marks take one font, so a mark stays over its letter.
    if (signs.some((sign) => !first(sign)) && signs.every(second)) add(signs.join(""), true);
    else for (const sign of signs) add(sign, !first(sign));
  }
  return parts.filter((part) => part.text);
}

/** The blocks of a file with each text in the fonts that can draw it. */
export function inFonts(blocks: Block[], onest: Uint8Array, noto: Uint8Array): Block[] {
  const inOnest = signsOf(onest);
  // A font has no glyph for the end of a line or for a tab, and pdfmake needs none.
  const first: Has = (sign) => "\n\r\t".includes(sign) || inOnest(sign);
  const second = signsOf(noto);
  const runs = (run: Run): Run[] => {
    const { text, ...look } = typeof run === "string" ? { text: run } : run;
    return split(text, first, second).map((part) => ({
      ...look,
      text: part.text,
      ...(part.other && { font: SECOND_FONT }),
    }));
  };
  const draw = ({ text, stack, columns, table, toc, ...rest }: Block): Block => ({
    ...rest,
    ...(text !== undefined && { text: [text].flat().flatMap(runs) }),
    ...(stack && { stack: stack.map(draw) }),
    ...(columns && { columns: columns.map(draw) }),
    ...(table && { table: { ...table, body: table.body.map((row) => row.map(draw)) } }),
    ...(toc && { toc: { title: draw(toc.title) } }),
  });
  return blocks.map(draw);
}
