// Steps of «Правка Учебника». The lesson model reads the new Digest, the contents of the Textbook and
// the related Entries: never the Source texts. Each step returns the event for the machine; a model
// that does not answer becomes MODEL_FAILED.
import type { LessonWord, TextbookEditEvent } from "@airepetitor/flows";
import type { StandardsPrompt } from "@airepetitor/formats";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type {
  Digest,
  LanguageCode,
  RuleView,
  TextbookEdit,
  TextbookSectionKey,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { material, materialDigest, profile, textbookEdit } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { languageName } from "../profiles/index.ts";
import { lessonModel } from "../../shared/models/roles.ts";
import { type Playbook, loadPlaybook, standardsFor } from "../playbook/index.ts";
import {
  type TextbookView,
  applyEdit,
  buildView,
  checkEdit,
  editRequest,
  editShape,
  faultedEdit,
  faultedOperations,
  fullEntries,
  keptRefs,
  leftOutEntries,
  moreEntries,
  rewrittenEntries,
  russianViolations,
  sectionTitles,
  unseenEntries,
  viewStatements,
  withFixedOperations,
} from "./textbook.ts";
import type { ForgetHelp } from "./dictionary.ts";
import { digestWords } from "./lessonWords.ts";
import { asBlock, cleanSheets, editWithoutPairs, shortExplanation, wholeSheets } from "./sheet.ts";
import { type TrimInput, trimEdit } from "./trim.ts";
import {
  askStructured,
  asksForViews,
  digestWithoutPairs,
  fill,
  fixMessage,
  mendedView,
  saveReport,
  simpleTable,
  viewFaults,
  violationTexts,
  swapDigestStatements,
} from "../digest/index.ts";
import { noteRedoWarning } from "../../shared/redo.ts";

interface EditInput {
  materialId: string;
  profileId: string;
  edition: string;
  /** The Profile's language, as the Playbook files name it. */
  language: string;
  languageCode: LanguageCode;
  playbook: Playbook;
  digest: Digest;
  /** The new Digest of a redo, as it is kept aside; null when no redo runs. */
  redoDigest: string | null;
  redo: boolean;
  /** The Digest whose edit is in the Textbook now, when the Material is processed again. */
  previous: Digest | null;
  view: TextbookView;
  titles: Record<TextbookSectionKey, string>;
}

/**
 * The Textbook as it is now: the Profile's queue lets only this Material edit it meanwhile. The
 * Material with its Profile, the stored Digest, the edited Digest and the view are one D1 batch.
 */
async function loadEditInput(env: Env, materialId: string): Promise<EditInput> {
  const d = drizzle(env.DB);
  const profileOfMaterial = d
    .select({ id: material.profileId })
    .from(material)
    .where(eq(material.id, materialId));
  const [[row], [stored], [edited], topics, entries, angles, links, sources] = await d.batch([
    d
      .select({ material, language: profile.language })
      .from(material)
      .innerJoin(profile, eq(profile.id, material.profileId))
      .where(eq(material.id, materialId)),
    d
      .select({ digest: materialDigest.digest })
      .from(materialDigest)
      .where(eq(materialDigest.materialId, materialId)),
    d
      .select({ digest: textbookEdit.digest })
      .from(textbookEdit)
      .where(eq(textbookEdit.materialId, materialId)),
    ...viewStatements(d, profileOfMaterial),
  ]);
  if (!row) throw new Error(`Material ${materialId} not found`);
  const edition = row.material.playbookEdition;
  if (!edition) throw new Error(`Material ${materialId} has no Playbook edition`);
  if (!stored) throw new Error(`Material ${materialId} has no Digest`);
  const playbook = await loadPlaybook(env, edition);
  return {
    materialId,
    profileId: row.material.profileId,
    edition,
    language: languageName(row.language as LanguageCode),
    languageCode: row.language as LanguageCode,
    playbook,
    // A redo edits by its new Digest, which takes the place of the old one with the edit.
    digest: JSON.parse(row.material.redoDigest ?? stored.digest) as Digest,
    redoDigest: row.material.redoDigest,
    redo: row.material.redoDigest !== null,
    previous: edited?.digest ? (JSON.parse(edited.digest) as Digest) : null,
    view: buildView({ topics, entries, angles, links, sources }),
    titles: sectionTitles(playbook),
  };
}

type TextbookOutline = Pick<EditInput, "view" | "titles">;

/** Everything the writer of an edit needs to know about the rules. */
const editRules = (p: Playbook, language: string, prompt: StandardsPrompt) =>
  [
    p.file("content/templates/textbook.md"),
    standardsFor(p, { ...prompt, learnedLanguage: language }),
    `# Запретные слова\n\n${p.checks.forbiddenWords.join(", ")}`,
    `# Глоссарий\n\n${p.file("GLOSSARY.md")}`,
  ].join("\n\n");

const system = (input: Pick<EditInput, "playbook" | "language">, prompt: StandardsPrompt) =>
  `${fill(input.playbook.file(`content/${prompt.agent}/${prompt.prompt}`), input.language)}\n\n${editRules(input.playbook, input.language, prompt)}`;

/** The message with the Entries that the first answer needed; none before it asked. */
const extraMessage = (input: EditInput, extra: readonly string[]) =>
  extra.length ? moreEntries(input.view, extra, input.materialId) : undefined;

/** The Entries the first request gives in full. */
const givenEntries = ({ view, digest, materialId }: EditInput) =>
  fullEntries(view, digest, materialId);

/**
 * Asks the lesson model for the edit; its sheets are cleaned. The first messages of every request
 * of one edit are the same, and a later request only adds `followUps` after them.
 */
async function askEdit(env: Env, input: EditInput, ...followUps: (string | undefined)[]) {
  const answer = await askStructured(
    env,
    lessonModel(env),
    input.materialId,
    "textbookEdit",
    editShape,
    "правки Учебника",
    system(input, { agent: "tutor", prompt: "textbook.md" }),
    editRequest(input.view, input.titles, input, givenEntries(input)),
    ...followUps,
  );
  return cleanSheets(
    answer,
    asksForViews(input.playbook.checks),
    input.view,
    rewrittenEntries(input.view, input.materialId, input.redo),
  );
}

/**
 * «Правка Учебника»: the operations on the Entries the new Digest touches. `extraEntries` are those
 * the first answer asked for or changed without seeing them.
 */
export async function writeEdit(
  env: Env,
  materialId: string,
  extraEntries: readonly string[],
): Promise<TextbookEditEvent> {
  const input = await loadEditInput(env, materialId);
  try {
    const edit = await askEdit(env, input, extraMessage(input, extraEntries));
    const asked = (edit.needEntries ?? []).flatMap(
      (key) => input.view.entryByKey.get(key)?.id ?? [],
    );
    const unseen = unseenEntries(input.view, edit, [...givenEntries(input), ...extraEntries]);
    const entries = [...new Set([...asked, ...unseen])];
    return entries.length ? { type: "NEEDS_ENTRIES", edit, entries } : { type: "DRAFTED", edit };
  } catch (error) {
    console.error("The lesson model could not write the Textbook edit", materialId, error);
    return { type: "MODEL_FAILED" };
  }
}

/** A fix by Code Checks: the model writes only the faulted operations, the others stay. */
export async function fixEdit(
  env: Env,
  materialId: string,
  edit: TextbookEdit,
  extraEntries: readonly string[],
): Promise<TextbookEditEvent> {
  const input = await loadEditInput(env, materialId);
  // The checks are pure: they find again what the flow sent here, now with the operations.
  const violations = checkEdit(input.view, edit, input.playbook.checks, materialId, input.redo);
  const faulted = faultedOperations(edit, violations);
  const taken = keptRefs(edit, faulted);
  try {
    const fix = await askEdit(
      env,
      input,
      extraMessage(input, extraEntries),
      fixMessage(input, "textbook-fix.md", violationTexts(violations), [
        `Операции с ошибками:\n\n${JSON.stringify(faultedEdit(edit, faulted), null, 2)}`,
        taken.length ? `Новые ref остальной правки уже заняты: ${taken.join(", ")}.` : "",
      ]),
    );
    return { type: "DRAFTED", edit: withFixedOperations(edit, fix, violations) };
  } catch (error) {
    console.error("The lesson model could not fix the Textbook edit", materialId, error);
    return { type: "MODEL_FAILED" };
  }
}

/** Code Checks of the edit. */
export async function checkEditStep(
  env: Env,
  materialId: string,
  edit: TextbookEdit,
): Promise<TextbookEditEvent> {
  const input = await loadEditInput(env, materialId);
  const violations = violationTexts(
    checkEdit(input.view, edit, input.playbook.checks, materialId, input.redo),
  );
  await saveReport(env, {
    materialId,
    kind: "textbookCodeChecks",
    round: 0,
    passed: violations.length === 0,
    findings: violations,
  });
  return { type: "CHECKED", violations };
}

/** The edit with each view without what code can drop from it: see `mendedView`. */
function mendedViews(edit: TextbookEdit): TextbookEdit {
  const mended = <T extends { view?: RuleView }>(part: T): T =>
    part.view ? { ...part, view: mendedView(part.view) } : part;
  return {
    ...edit,
    createEntries: edit.createEntries.map(mended),
    updateEntries: edit.updateEntries.map(mended),
  };
}

/**
 * Trims an edit that its fixes did not make right (ADR 0027). A table loses its wrong formulas and a
 * correction view its pairs with two equal sides (ADR 0041). A sheet written in full whose view
 * stays wrong gets a `simple` table of what the trim leaves, and a long explanation is cut to its
 * first sentences (ADR 0032). A wrong change of a view is removed with the other wrong parts.
 */
export function trimSheets(input: TrimInput, edit: TextbookEdit): ReturnType<typeof trimEdit> {
  const max = input.checks.maxCaptionWords;
  if (max === undefined) return trimEdit(input, edit);
  const mended = mendedViews(edit);
  const rewritten = rewrittenEntries(input.view, input.materialId, input.redo ?? false);
  // The sheets written in full with a wrong view, by ref: what was written.
  const failed = new Map<string, RuleView | undefined>();
  for (const { ref, sheet } of wholeSheets(input.view, mended, rewritten)) {
    const wrong =
      viewFaults(asBlock(sheet), max).length > 0 ||
      russianViolations({ createEntries: [{ view: sheet.view }] } as TextbookEdit, input.checks)
        .length > 0;
    // With no example and no form there is no table to show: the trim leaves the sheet out.
    const shown = sheet.examples.length || simpleTable(asBlock(sheet));
    if (wrong && shown) failed.set(ref, sheet.view);
  }
  // It holds the place of the table until the trim has settled the examples.
  const held = <T extends { view?: RuleView }>(part: T, ref: string): T =>
    failed.has(ref) ? { ...part, view: { kind: "simple" as const } } : part;
  const shortened: TextbookEdit = {
    ...mended,
    createEntries: mended.createEntries.map((e) =>
      held({ ...e, rule: shortExplanation(e.rule) }, e.ref),
    ),
    updateEntries: mended.updateEntries.map((u) =>
      held(u.rule ? { ...u, rule: shortExplanation(u.rule) } : u, u.entry),
    ),
    upsertAngles: mended.upsertAngles.map((a) => ({
      ...a,
      text: shortExplanation([a.text]).join(" "),
    })),
  };
  const trimmed = trimEdit(input, shortened);
  const settled = new Map(
    wholeSheets(input.view, trimmed.edit, rewritten).flatMap(({ ref, sheet }) => {
      if (!failed.has(ref)) return [];
      const table = simpleTable(asBlock({ ...sheet, view: failed.get(ref) }));
      return [[ref, { kind: "simple" as const, ...(table && { table }) }] as const];
    }),
  );
  const withTable = <T extends { view?: RuleView }>(part: T, ref: string): T => {
    const view = settled.get(ref);
    return view ? { ...part, view } : part;
  };
  return {
    ...trimmed,
    edit: {
      ...trimmed.edit,
      createEntries: trimmed.edit.createEntries.map((e) => withTable(e, e.ref)),
      updateEntries: trimmed.edit.updateEntries.map((u) => withTable(u, u.entry)),
    },
  };
}

/**
 * Removes what the Code Checks find wrong in an edit that its fixes did not make right. A lesson with
 * `words` for «Словарь», or with pairs to remove from «Конспект», has something to add with no rule
 * left. A redo whose trimmed edit leaves out an Entry of the lesson adds nothing: the edit is
 * rejected, the redo fails after its retries and the old content stays (ADR 0036).
 */
export async function trimEditStep(
  env: Env,
  materialId: string,
  edit: TextbookEdit,
  words: readonly LessonWord[] | null,
): Promise<TextbookEditEvent> {
  const input = await loadEditInput(env, materialId);
  const hasWords = (words ?? digestWords(input.digest, input.languageCode)).length > 0;
  const trimmed = trimSheets({ ...input, checks: input.playbook.checks }, edit);
  const leftOut = input.redo ? leftOutEntries(input.view, trimmed.edit, materialId) : [];
  const nothing = trimmed.empty && !hasWords && !trimmed.edit.falseMistakes?.length;
  return { type: "TRIMMED", ...trimmed, empty: leftOut.length > 0 || nothing };
}

/**
 * Applies the edit to save. The pairs it names as correct language leave «Конспект» and the edit in
 * the same batch. The event names the Entries it touched and what was skipped, for the Chat.
 * `flowKey` names this run of the flow. `words` are those of the word step; null when it failed, and
 * then the words of the «Конспект» go into «Словарь». `forgetHelp` is for the words a redo replaces.
 */
export async function applyEditStep(
  env: Env,
  materialId: string,
  edit: TextbookEdit,
  skipped: string[],
  flowKey: string,
  words: readonly LessonWord[] | null,
  forgetHelp: ForgetHelp,
): Promise<TextbookEditEvent> {
  const input = await loadEditInput(env, materialId);
  const correct = edit.falseMistakes ?? [];
  const digest = digestWithoutPairs(input.digest, correct);
  const stored = JSON.stringify(digest);
  const d = drizzle(env.DB);
  const cleaned = d
    .update(materialDigest)
    .set({ digest: stored })
    .where(eq(materialDigest.materialId, materialId));
  // A redo puts its new Digest in place in the same write as the edit and the words.
  const alongside = input.redoDigest
    ? [
        ...swapDigestStatements(d, materialId, stored, input.edition),
        d.update(material).set({ textbookStatus: "done" }).where(eq(material.id, materialId)),
        noteRedoWarning(d, materialId, { leftOut: skipped }),
      ]
    : correct.length
      ? [cleaned]
      : [];
  const touched = await applyEdit(env, input.view, editWithoutPairs(input.view, edit, correct), {
    ...input,
    digest,
    words: words ?? digestWords(input.digest, input.languageCode),
    applyKey: flowKey,
    alongside,
    redo: input.redoDigest ? { forgetHelp } : undefined,
  });
  return { type: "SAVED", touched, skipped };
}
