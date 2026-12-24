// Steps of «Правка Учебника». The Tutor and the Methodologist read only the new Digest, the outline
// of the Textbook and the touched Entries: never the Source texts. Each step returns the event for
// the machine; a model that does not answer becomes MODEL_FAILED.
import {
  EDIT_KINDS as EDIT_KIND_LIST,
  type ReviewError,
  type TextbookEditEvent,
  errorScore,
} from "@airepetitor/flows";
import type { StandardsPrompt } from "@airepetitor/formats";
import { asc, eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type {
  Digest,
  LanguageCode,
  RuleView,
  TextbookEdit,
  TextbookSectionKey,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import {
  dictionaryTopic,
  material,
  materialDigest,
  profile,
  textbookEdit,
} from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { languageName } from "../profiles/index.ts";
import { type ChatMessage, parseJson } from "../../shared/models/chat.ts";
import { textbookMethodologistModel } from "../../shared/models/roles.ts";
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
  previousDigestBlock,
  russianViolations,
  sectionTitles,
  touchedEntries,
  unseenEntries,
  viewStatements,
} from "./textbook.ts";
import { shortenedExamples } from "./dictionary.ts";
import { asBlock, cleanSheets, shortExplanation } from "./sheet.ts";
import { type TrimInput, namedPieces, trimEdit } from "./trim.ts";
import { type ModelEdit, cleanEdit } from "./wordFields.ts";
import {
  METHODOLOGIST_MAX_TOKENS,
  ask,
  askStructured,
  asksForViews,
  digestText,
  fill,
  proveReview,
  readReview,
  saveReport,
  simpleTable,
  versionId,
  viewFaults,
} from "../digest/index.ts";
import { flowRunId } from "../../shared/instanceId.ts";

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
  /** The Digest whose edit is in the Textbook now, when the Material is processed again. */
  previous: Digest | null;
  view: TextbookView;
  titles: Record<TextbookSectionKey, string>;
  dictionaryTopics: string[];
}

/**
 * The Textbook as it is now: the Profile's queue lets only this Material edit it meanwhile. The
 * Material with its Profile, the stored Digest, the edited Digest, the Topics of the Dictionary and
 * the view are one D1 batch.
 */
async function loadEditInput(env: Env, materialId: string): Promise<EditInput> {
  const d = drizzle(env.DB);
  const profileOfMaterial = d
    .select({ id: material.profileId })
    .from(material)
    .where(eq(material.id, materialId));
  const [[row], [stored], [edited], dictionary, topics, entries, angles, links, sources] =
    await d.batch([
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
      d
        .select({ title: dictionaryTopic.title })
        .from(dictionaryTopic)
        .where(inArray(dictionaryTopic.profileId, profileOfMaterial))
        .orderBy(asc(dictionaryTopic.position)),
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
    digest: JSON.parse(stored.digest) as Digest,
    previous: edited?.digest ? (JSON.parse(edited.digest) as Digest) : null,
    view: buildView({ topics, entries, angles, links, sources }),
    titles: sectionTitles(playbook),
    dictionaryTopics: dictionary.map((t) => t.title),
  };
}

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

/** The Tutor's answer as the edit: its words and its sheets cleaned. */
const answeredEdit = (input: EditInput, answer: ModelEdit) =>
  cleanSheets(
    cleanEdit(answer, input.languageCode, input.digest),
    asksForViews(input.playbook.checks),
    input.view,
  );

/** «Правка Учебника»: the Tutor's operations on the Entries the new Digest touches. */
export async function writeEdit(
  env: Env,
  materialId: string,
  extraEntries: readonly string[],
): Promise<TextbookEditEvent> {
  const input = await loadEditInput(env, materialId);
  const full = fullEntries(input, extraEntries);
  try {
    const answer = await askStructured(
      env,
      materialId,
      "textbookEdit",
      editShape,
      "правки Учебника",
      system(input, { agent: "tutor", prompt: "textbook.md" }),
      editRequest(input.view, input.titles, input, full),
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

/** A revision of the edit: by Code Check violations or by the Methodologist's report. */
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
  const violations = checkEdit(input.view, edit, input.playbook.checks, materialId, input.digest);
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
  view: TextbookView;
  titles: Record<TextbookSectionKey, string>;
  edit: TextbookEdit;
  /** The Code Check violations that are still there. */
  violations: readonly string[];
}

/**
 * Tells the Methodologist which word examples the Code Check let through with the middle of a
 * sentence left out. It is in code: the Edition of an old Material has no such instruction.
 */
const shortenedNote = (examples: readonly string[]) =>
  examples.length
    ? `Примеры слов, сокращённые из предложения Конспекта: ${examples.map((x) => `«${x}»`).join(", ")}. Это не «добавлено», если фраза законченная и смысл тот же. Если фраза незаконченная или смысл другой, это «факт».`
    : "";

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
        shortenedNote(shortenedExamples(input.edit, input.digest)),
        `# Конспект нового материала\n\n${digestText(input.digest)}`,
        previousDigestBlock(input.previous),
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

/**
 * Trims an edit that no review accepted (ADR 0027). A new sheet whose view stays wrong gets a
 * `simple` table of what the trim leaves, and a long explanation is cut to its first sentences
 * (ADR 0032). A wrong change of a view is removed with the other wrong parts.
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
  // The new sheets with a wrong view, by ref: what was written and whether the report faults it.
  const failed = new Map<string, { written?: RuleView; reported: boolean }>();
  const createEntries = edit.createEntries.map((e, i) => {
    const rule = shortExplanation(e.rule);
    const reported = found.some((f) => f.pieces.includes(`createEntries.${i}.view`));
    const wrong =
      reported ||
      viewFaults(asBlock(e), max).length > 0 ||
      russianViolations({ createEntries: [{ view: e.view }] } as TextbookEdit, input.checks)
        .length > 0;
    // With no example and no form there is no table to show: the trim leaves the sheet out.
    const shown = e.examples.length || (!reported && simpleTable(asBlock(e), false));
    if (!wrong || !shown) return { ...e, rule };
    failed.set(e.ref, { written: e.view, reported });
    // It holds the place of the table until the trim has settled the examples.
    return { ...e, rule, view: { kind: "simple" as const } };
  });
  const shortened: TextbookEdit = {
    ...edit,
    createEntries,
    updateEntries: edit.updateEntries.map((u) =>
      u.rule ? { ...u, rule: shortExplanation(u.rule) } : u,
    ),
    upsertAngles: edit.upsertAngles.map((a) => ({
      ...a,
      text: shortExplanation([a.text]).join(" "),
    })),
  };
  // A remark about a text that is gone already has had its effect.
  const left = found
    .filter((f) => !f.pieces.length || namedPieces(input, shortened, f.remark.quote).length)
    .map((f) => f.remark);
  const trimmed = trimEdit(input, shortened, left);
  return {
    ...trimmed,
    edit: {
      ...trimmed.edit,
      createEntries: trimmed.edit.createEntries.map((e) => {
        const was = failed.get(e.ref);
        if (!was) return e;
        const table = simpleTable(asBlock({ ...e, view: was.written }), was.reported);
        return { ...e, view: { kind: "simple" as const, ...(table && { table }) } };
      }),
    },
  };
}

/** Removes what the remarks and the Code Checks find wrong in an edit that was not accepted. */
export async function trimEditStep(
  env: Env,
  materialId: string,
  reviewed: { edit: TextbookEdit; errors: readonly ReviewError[] },
): Promise<TextbookEditEvent> {
  const input = await loadEditInput(env, materialId);
  const trimmed = trimSheets(
    { ...input, checks: input.playbook.checks },
    reviewed.edit,
    reviewed.errors,
  );
  return { type: "TRIMMED", ...trimmed };
}

/**
 * Applies the edit to save: the best accepted one, or a trimmed one. The event names the Entries it
 * touched and what was skipped, for the Chat. The version of its round is marked as chosen in the
 * batch of the edit. `flowKey` is the one of its review.
 */
export async function applyEditStep(
  env: Env,
  materialId: string,
  best: { round: number; edit: TextbookEdit },
  skipped: string[],
  flowKey: string,
): Promise<TextbookEditEvent> {
  const input = await loadEditInput(env, materialId);
  const run = flowRunId(materialId, input.runId, flowKey);
  const touched = await applyEdit(env, input.view, best.edit, {
    ...input,
    applyKey: flowKey,
    chosenVersion: versionId(run, "textbook", best.round),
  });
  return { type: "SAVED", touched, skipped };
}
