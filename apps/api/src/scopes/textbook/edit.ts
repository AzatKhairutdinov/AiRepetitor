// Steps of «Правка Учебника». The Tutor and the Methodologist read only the new Digest, the outline
// of the Textbook and the touched Entries: never the Source texts. Each step returns the event for
// the machine; a model that does not answer becomes MODEL_FAILED.
import {
  EDIT_KINDS as EDIT_KIND_LIST,
  type LessonWord,
  type ReviewError,
  type TextbookEditEvent,
  errorScore,
} from "@airepetitor/flows";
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
import { type ChatMessage, parseJson } from "../../shared/models/chat.ts";
import { textbookMethodologistModel, tutorModel } from "../../shared/models/roles.ts";
import { type Playbook, loadPlaybook, standardsFor } from "../playbook/index.ts";
import {
  type TextbookView,
  applyEdit,
  buildView,
  checkEdit,
  contributedEntries,
  editRequest,
  editShape,
  editText,
  entriesBefore,
  faultedEdit,
  faultedOperations,
  keptRefs,
  leftOutEntries,
  lessonBlock,
  previousDigestBlock,
  rewrittenEntries,
  russianViolations,
  sectionTitles,
  touchedEntries,
  unseenEntries,
  viewStatements,
  withFixedOperations,
} from "./textbook.ts";
import type { ForgetHelp } from "./dictionary.ts";
import { digestWords } from "./lessonWords.ts";
import { asBlock, cleanSheets, shortExplanation, wholeSheets } from "./sheet.ts";
import { type TrimInput, namedPieces, trimEdit } from "./trim.ts";
import {
  METHODOLOGIST_MAX_TOKENS,
  ask,
  askStructured,
  asksForViews,
  digestText,
  fill,
  fixMessage,
  mendedView,
  proveReview,
  readReview,
  saveReport,
  simpleTable,
  versionId,
  viewFaults,
  violationTexts,
  swapDigestStatements,
} from "../digest/index.ts";
import { flowRunId } from "../../shared/instanceId.ts";
import { noteRedoWarning } from "../../shared/redo.ts";

/** Finding kinds of the edit review, as the review and the measurements read them. */
export const EDIT_KINDS: ReadonlySet<ReviewError["kind"]> = new Set(EDIT_KIND_LIST);

interface EditInput {
  materialId: string;
  profileId: string;
  edition: string;
  /** The Profile's language, as the Playbook files name it. */
  language: string;
  languageCode: LanguageCode;
  /** The Material's Workflow run, which tells one Processing's versions from another's. */
  runId: string | null;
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
    runId: row.material.processingRunId,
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

/** Everything a writer or a reviewer of an edit needs to know about the rules. */
const editRules = (p: Playbook, language: string, prompt: StandardsPrompt) =>
  [
    p.file("content/templates/textbook.md"),
    standardsFor(p, { ...prompt, learnedLanguage: language }),
    `# Запретные слова\n\n${p.checks.forbiddenWords.join(", ")}`,
    `# Глоссарий\n\n${p.file("GLOSSARY.md")}`,
  ].join("\n\n");

const system = (input: Pick<EditInput, "playbook" | "language">, prompt: StandardsPrompt) =>
  `${fill(input.playbook.file(`content/${prompt.agent}/${prompt.prompt}`), input.language)}\n\n${editRules(input.playbook, input.language, prompt)}`;

/**
 * Entries given in full: the ones this Material already put something into (it is processed
 * again), the ones matched by title, and the ones the machine asked for.
 */
const fullEntries = (input: EditInput, extra: readonly string[]) => [
  ...new Set([
    ...contributedEntries(input.view, input.materialId),
    ...touchedEntries(input.view, input.digest),
    ...extra,
  ]),
];

/** The Tutor's answer as the edit: its sheets cleaned. */
const answeredEdit = (input: EditInput, answer: TextbookEdit) =>
  cleanSheets(
    answer,
    asksForViews(input.playbook.checks),
    input.view,
    rewrittenEntries(input.view, input.materialId, input.redo),
  );

/** What the Tutor reads to write an edit. */
const writePrompt = (
  input: Parameters<typeof system>[0] & Parameters<typeof editRequest>[2] & TextbookOutline,
  full: readonly string[],
) => ({
  system: system(input, { agent: "tutor", prompt: "textbook.md" }),
  user: editRequest(input.view, input.titles, input, full),
});

/** «Правка Учебника»: the Tutor's operations on the Entries the new Digest touches. */
export async function writeEdit(
  env: Env,
  materialId: string,
  extraEntries: readonly string[],
): Promise<TextbookEditEvent> {
  const input = await loadEditInput(env, materialId);
  const full = fullEntries(input, extraEntries);
  const prompt = writePrompt(input, full);
  try {
    const answer = await askStructured(
      env,
      tutorModel(env),
      materialId,
      "textbookEdit",
      editShape,
      "правки Учебника",
      prompt.system,
      prompt.user,
    );
    const edit = answeredEdit(input, answer);
    const unseen = unseenEntries(input.view, edit, full);
    return unseen.length
      ? { type: "NEEDS_ENTRIES", edit, entries: unseen }
      : { type: "DRAFTED", edit };
  } catch (error) {
    console.error("Tutor could not write the Textbook edit", materialId, error);
    return { type: "MODEL_FAILED" };
  }
}

/** A fix by Code Checks: the Tutor writes only the faulted operations, the others stay. */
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
  const prompt = writePrompt(input, fullEntries(input, extraEntries));
  try {
    const answer = await askStructured(
      env,
      tutorModel(env),
      materialId,
      "textbookEdit",
      editShape,
      "правки Учебника",
      prompt.system,
      prompt.user,
      fixMessage(input, "textbook-fix.md", violationTexts(violations), [
        `Операции с ошибками:\n\n${JSON.stringify(faultedEdit(edit, faulted), null, 2)}`,
        taken.length ? `Новые ref остальной правки уже заняты: ${taken.join(", ")}.` : "",
      ]),
    );
    const fix = answeredEdit(input, answer);
    return { type: "DRAFTED", edit: withFixedOperations(edit, fix, violations) };
  } catch (error) {
    console.error("Tutor could not fix the Textbook edit", materialId, error);
    return { type: "MODEL_FAILED" };
  }
}

/** A revision of the edit by the Methodologist's report: the Tutor writes it whole again. */
export async function reviseEdit(
  env: Env,
  materialId: string,
  edit: TextbookEdit,
  remarks: string[],
  extraEntries: readonly string[],
): Promise<TextbookEditEvent> {
  const input = await loadEditInput(env, materialId);
  try {
    const revised = await askStructured(
      env,
      tutorModel(env),
      materialId,
      "textbookEdit",
      editShape,
      "правки Учебника",
      system(input, { agent: "tutor", prompt: "textbook-revise.md" }),
      [
        `Замечания:\n${remarks.map((r, i) => `${i + 1}. ${r}`).join("\n")}`,
        `Правка:\n\n${JSON.stringify(edit, null, 2)}`,
        editRequest(input.view, input.titles, input, fullEntries(input, extraEntries)),
      ].join("\n\n"),
    );
    return { type: "DRAFTED", edit: answeredEdit(input, revised) };
  } catch (error) {
    console.error("Tutor could not revise the Textbook edit", materialId, error);
    return { type: "MODEL_FAILED" };
  }
}

/** Code Checks of the edit. */
export async function checkEditStep(
  env: Env,
  materialId: string,
  edit: TextbookEdit,
  round: number,
): Promise<TextbookEditEvent> {
  const input = await loadEditInput(env, materialId);
  const violations = violationTexts(
    checkEdit(input.view, edit, input.playbook.checks, materialId, input.redo),
  );
  await saveReport(env, {
    materialId,
    kind: "textbookCodeChecks",
    round,
    passed: violations.length === 0,
    findings: violations,
  });
  return { type: "CHECKED", violations };
}

/** What the edit review reads: the real Methodologist and the measurements get the same messages. */
export interface EditReviewInput {
  materialId: string;
  playbook: Playbook;
  /** The Profile's language, as the Playbook files name it. */
  language: string;
  /** The new Digest. */
  digest: Digest;
  /** The Digest whose edit is in the Textbook now, when the Material is processed again. */
  previous: Digest | null;
  /** The lesson is made again. */
  redo?: boolean;
  view: TextbookView;
  titles: Record<TextbookSectionKey, string>;
  edit: TextbookEdit;
  /** The Code Check violations that are still there. */
  violations: readonly string[];
}

/** The messages of the edit review. */
export function editReviewMessages(input: EditReviewInput): ChatMessage[] {
  return [
    { role: "system", content: system(input, { agent: "methodologist", prompt: "textbook.md" }) },
    {
      role: "user",
      content: [
        input.violations.length
          ? `Нарушения Проверок кодом, которые остались:\n${input.violations.join("\n")}`
          : "",
        `# Конспект нового материала\n\n${digestText(input.digest)}`,
        previousDigestBlock(input.previous),
        input.redo ? lessonBlock(input.view, input.materialId) : "",
        `# Пункты до правки\n\n${entriesBefore(input.view, input.edit, input.materialId)}`,
        `# Правка\n\n${editText(input.view, input.titles, input.edit)}`,
      ]
        .filter(Boolean)
        .join("\n\n"),
    },
  ];
}

/**
 * The Methodologist compares the edit with the Digest, which is already checked. `flowKey` names
 * this run of the Textbook flow; the reviewed edit is stored as a version of it.
 */
export async function reviewEdit(
  env: Env,
  materialId: string,
  edit: TextbookEdit,
  round: number,
  violations: string[],
  flowKey: string,
): Promise<TextbookEditEvent> {
  const input = await loadEditInput(env, materialId);
  try {
    const answer = await ask(
      env,
      textbookMethodologistModel(env),
      materialId,
      "reviewTextbookEdit",
      editReviewMessages({ ...input, edit, violations }),
      { json: true, maxTokens: METHODOLOGIST_MAX_TOKENS },
    );
    const review = proveReview(readReview(parseJson(answer), EDIT_KINDS), {
      text: editText(input.view, input.titles, edit),
      sources: [input.digest, ...(input.previous ? [input.previous] : [])].map(digestText),
    });
    const score = errorScore(review.errors, violations.length, input.playbook.weights.textbook);
    await saveReport(
      env,
      {
        materialId,
        kind: "textbookMethodologist",
        round,
        passed: review.passed,
        findings: {
          errors: review.errors,
          dropped: review.dropped,
          codeViolations: violations,
        },
      },
      {
        materialId,
        run: flowRunId(materialId, input.runId, flowKey),
        flow: "textbook",
        round,
        content: edit,
        errors: review.errors,
        violations,
        score,
        accepted: review.passed,
      },
    );
    return { type: "REVIEWED", passed: review.passed, errors: review.errors, score };
  } catch (error) {
    console.error("Methodologist could not review the Textbook edit", materialId, error);
    return { type: "MODEL_FAILED" };
  }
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
 * Trims an edit that no review accepted (ADR 0027). A table loses its wrong formulas and a
 * correction view its pairs with two equal sides (ADR 0041). A sheet written in full whose view
 * stays wrong gets a `simple` table of what the trim leaves, and a long explanation is cut to its
 * first sentences (ADR 0032). A wrong change of a view is removed with the other wrong parts.
 */
export function trimSheets(
  input: TrimInput,
  edit: TextbookEdit,
  remarks: readonly ReviewError[],
): ReturnType<typeof trimEdit> {
  const max = input.checks.maxCaptionWords;
  if (max === undefined) return trimEdit(input, edit, remarks);
  const found = remarks.map((remark) => ({
    remark,
    pieces: namedPieces(input, edit, remark.quote),
  }));
  const mended = mendedViews(edit);
  const rewritten = rewrittenEntries(input.view, input.materialId, input.redo ?? false);
  // The sheets written in full with a wrong view, by ref: what was written and whether the report
  // faults it.
  const failed = new Map<string, { written?: RuleView; reported: boolean }>();
  for (const { path, ref, sheet } of wholeSheets(input.view, mended, rewritten)) {
    // A remark about a part that is gone already has had its effect.
    const reported = found.some(
      (f) =>
        f.pieces.includes(`${path}.view`) && namedPieces(input, mended, f.remark.quote).length > 0,
    );
    const wrong =
      reported ||
      viewFaults(asBlock(sheet), max).length > 0 ||
      russianViolations({ createEntries: [{ view: sheet.view }] } as TextbookEdit, input.checks)
        .length > 0;
    // With no example and no form there is no table to show: the trim leaves the sheet out.
    const shown = sheet.examples.length || (!reported && simpleTable(asBlock(sheet), false));
    if (wrong && shown) failed.set(ref, { written: sheet.view, reported });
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
  // A remark about a text that is gone already has had its effect.
  const left = found
    .filter((f) => !f.pieces.length || namedPieces(input, shortened, f.remark.quote).length)
    .map((f) => f.remark);
  const trimmed = trimEdit(input, shortened, left);
  const settled = new Map(
    wholeSheets(input.view, trimmed.edit, rewritten).flatMap(({ ref, sheet }) => {
      const was = failed.get(ref);
      if (!was) return [];
      const table = simpleTable(asBlock({ ...sheet, view: was.written }), was.reported);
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
 * Removes what the remarks and the Code Checks find wrong in an edit that was not accepted.
 * A lesson with `words` for «Словарь» has something to add with no rule left. A redo whose trimmed
 * edit leaves out an Entry of the lesson adds nothing: the edit is rejected, the redo fails after
 * its retries and the old content stays (ADR 0036).
 */
export async function trimEditStep(
  env: Env,
  materialId: string,
  reviewed: { edit: TextbookEdit; errors: readonly ReviewError[] },
  words: readonly LessonWord[] | null,
): Promise<TextbookEditEvent> {
  const input = await loadEditInput(env, materialId);
  const hasWords = (words ?? digestWords(input.digest, input.languageCode)).length > 0;
  const trimmed = trimSheets(
    { ...input, checks: input.playbook.checks },
    reviewed.edit,
    reviewed.errors,
  );
  const leftOut = input.redo ? leftOutEntries(input.view, trimmed.edit, materialId) : [];
  const empty = leftOut.length > 0 || (trimmed.empty && !hasWords);
  return { type: "TRIMMED", ...trimmed, empty };
}

/**
 * Applies the edit to save: the best accepted one, or a trimmed one. The event names the Entries it
 * touched and what was skipped, for the Chat. The version of its round is marked as chosen in the
 * batch of the edit. `flowKey` is the one of its review. `words` are those of the word step; null
 * when it failed, and then the words of the «Конспект» go into «Словарь». `forgetHelp` is for the
 * words a redo replaces.
 */
export async function applyEditStep(
  env: Env,
  materialId: string,
  best: { round: number; edit: TextbookEdit },
  skipped: string[],
  flowKey: string,
  words: readonly LessonWord[] | null,
  forgetHelp: ForgetHelp,
): Promise<TextbookEditEvent> {
  const input = await loadEditInput(env, materialId);
  const run = flowRunId(materialId, input.runId, flowKey);
  const d = drizzle(env.DB);
  // A redo puts its new Digest in place in the same write as the edit and the words.
  const swap = input.redoDigest
    ? [
        ...swapDigestStatements(d, materialId, input.redoDigest, input.edition),
        d.update(material).set({ textbookStatus: "done" }).where(eq(material.id, materialId)),
        noteRedoWarning(d, materialId, { leftOut: skipped }),
      ]
    : [];
  const touched = await applyEdit(env, input.view, best.edit, {
    ...input,
    words: words ?? digestWords(input.digest, input.languageCode),
    applyKey: flowKey,
    chosenVersion: versionId(run, "textbook", best.round),
    alongside: swap,
    redo: input.redoDigest ? { forgetHelp } : undefined,
  });
  return { type: "SAVED", touched, skipped };
}
