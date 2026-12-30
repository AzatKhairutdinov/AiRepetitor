// What one press of «Скачать» puts into its file. All of it is read at the press, so the file has
// the texts as they are now, with all corrections.
import {
  materialsGetDigest,
  profileMaterialsListMaterials,
  profilesGetDictionary,
  profilesGetTextbook,
} from "@airepetitor/contract/react-query";
import { materialTitle } from "@/shared/labels.ts";
import { lessonNames } from "@/shared/lessonName.ts";
import { lessonNumber } from "@/shared/lessonNumber.ts";
import { PRODUCT_NAME } from "@/lib/product.ts";
import type {
  LanguageCode,
  MaterialSummary,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { dictionaryPart } from "./dictionaryPart.ts";
import { lessonPart } from "./lessonPart.ts";
import { read } from "./read.ts";
import type { Block, Sheet } from "./sheet.ts";
import { textbookPart } from "./textbookPart.ts";

/** A notebook of one language, under the name that its file shows. */
export interface Notebook {
  id: string;
  language: LanguageCode;
  name: string;
}

/** What goes into one file. `notebook` alone is all of it. */
export type Choice =
  | { part: "dictionary"; notebook: Notebook }
  | { part: "textbook"; notebook: Notebook }
  | { part: "notebook"; notebook: Notebook }
  | { part: "lesson"; notebook: Notebook; materialId: string };

/** «Bluepen, Испанский, Урок 1», without the signs that a name of a file cannot hold. */
export const fileName = (...names: string[]) =>
  [PRODUCT_NAME, ...names].join(", ").replace(/[\\/:*?"<>|\p{Cc}]/gu, "-");

/** The data of a read that has to succeed. */
function data<R extends { status: number; data: unknown }>(
  res: R,
): Extract<R, { status: 200 }>["data"] {
  if (res.status !== 200) throw new Error(`A read for the file answered ${res.status}`);
  return (res as Extract<R, { status: 200 }>).data;
}

/** «Словарь», or null with no words. */
async function dictionary({ id, language }: Notebook, cyrillic: boolean) {
  const found = data(await read(() => profilesGetDictionary(id)));
  return found.topics.some((t) => t.words.length > 0)
    ? dictionaryPart(found, language, cyrillic)
    : null;
}

/** «Учебник», or null with no Topics. */
async function textbook({ id, language }: Notebook, cyrillic: boolean) {
  const found = data(await read(() => profilesGetTextbook(id)));
  return found.sections.some((s) => s.topics.length > 0)
    ? textbookPart(found, language, cyrillic)
    : null;
}

/** The lessons of the notebook, the newest first, as the API lists them. */
const lessons = async ({ id }: Notebook) =>
  data(await read(() => profileMaterialsListMaterials(id))).items;

/** One lesson under its name; null for one processed before a lesson had its own page. */
async function lesson(
  { language }: Notebook,
  material: MaterialSummary,
  all: MaterialSummary[],
  cyrillic: boolean,
) {
  const res = await read(() => materialsGetDigest(material.id));
  if (res.status === 404) return null;
  const { heading, line } = lessonNames(lessonNumber(all, material.id), materialTitle(material));
  return {
    heading,
    blocks: lessonPart({ heading, topic: line, digest: data(res) }, language, cyrillic),
  };
}

/** All of a notebook: its lessons from the oldest, then «Учебник», then «Словарь». */
async function everything(notebook: Notebook, cyrillic: boolean): Promise<Block[]> {
  const all = await lessons(notebook);
  const parts: (Block[] | null)[] = [];
  for (const material of all.filter((m) => m.status === "digestReady").reverse())
    parts.push((await lesson(notebook, material, all, cyrillic))?.blocks ?? null);
  parts.push(await textbook(notebook, cyrillic), await dictionary(notebook, cyrillic));
  // Each part starts a page of its own.
  return parts
    .filter((part) => part !== null)
    .flatMap(([first, ...rest], i) => [
      i === 0 ? first! : { ...first, pageBreak: "before" as const },
      ...rest,
    ]);
}

export async function makeSheet(choice: Choice, inCyrillic: boolean): Promise<Sheet> {
  const { notebook } = choice;
  const cyrillic = inCyrillic && notebook.language === "sr";
  let content: Block[] | null = null;
  let names = [notebook.name];
  if (choice.part === "notebook") content = await everything(notebook, cyrillic);
  else if (choice.part === "dictionary") {
    content = await dictionary(notebook, cyrillic);
    names.push("Словарь");
  } else if (choice.part === "textbook") {
    content = await textbook(notebook, cyrillic);
    names.push("Учебник");
  } else {
    const all = await lessons(notebook);
    const material = all.find((m) => m.id === choice.materialId);
    const made = material && (await lesson(notebook, material, all, cyrillic));
    if (made) {
      content = made.blocks;
      names = [notebook.name, made.heading];
    }
  }
  if (!content?.length) throw new Error("There is nothing to put into the file");
  return { title: fileName(...names), notebook: notebook.name, content };
}
