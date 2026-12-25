// What the Tutor and the Methodologist read in one Processing: the Material's Source texts,
// the Profile's language and the Playbook edition fixed at the start.
import { and, asc, eq, isNull, ne, or } from "drizzle-orm";
import { type DrizzleD1Database, drizzle } from "drizzle-orm/d1";
import { type SourceKind, type StandardsPrompt, isMedia } from "@airepetitor/formats";
import type {
  LanguageCode,
  ModelStep,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { material, materialDigest, profile, source, sourceText } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { objectStoreFor } from "../../shared/storage.ts";
import { languageName } from "../profiles/index.ts";
import {
  type ChatMessage,
  type ChatOptions,
  type ModelConfig,
  ModelUnavailable,
  chat,
} from "../../shared/models/chat.ts";
import { type Playbook, embeddedPlaybook, loadPlaybook, standardsFor } from "../playbook/index.ts";
import {
  costMicroUsd,
  recordCall,
  reserveSessionCall,
  settleSessionCall,
} from "../economy/index.ts";

export interface SourceInput {
  fileName: string;
  text: string;
  /** The text of an audio or video file: speech recognition may have garbled it. */
  recording?: boolean;
}

export interface MaterialInput {
  materialId: string;
  profileId: string;
  language: string;
  languageCode: LanguageCode;
  /** The saved Digest as stored, which is JSON; null until it is written. */
  digestJson: string | null;
  /** The Material's Workflow run, which tells one Processing's versions from another's. */
  runId: string | null;
  /** The Learner pressed «Всё равно разобрать»: the Digest holds only what the Material holds. */
  forced: boolean;
  playbook: Playbook;
  sources: SourceInput[];
}

/** The query of the Source texts of a Material, without those of skipped files, in Source order. */
export const sourceTextsQuery = (d: DrizzleD1Database, materialId: string) =>
  d
    .select({ fileName: source.fileName, kind: source.kind, textKey: sourceText.textKey })
    .from(sourceText)
    .innerJoin(source, eq(source.id, sourceText.sourceId))
    .where(
      and(
        eq(source.materialId, materialId),
        or(isNull(source.relevance), ne(source.relevance, "skipped")),
      ),
    )
    .orderBy(asc(source.position));

/** The Source texts of the rows of `sourceTextsQuery`, from storage. */
export function readSources(
  env: Env,
  rows: Awaited<ReturnType<typeof sourceTextsQuery>>,
): Promise<SourceInput[]> {
  const store = objectStoreFor(env);
  return Promise.all(
    rows.map(async (t) => {
      const text = await store.readText(t.textKey);
      // An empty text would give a Digest of nothing: the step fails, and the Material with it.
      if (text === null) throw new Error(`The text of ${t.fileName} is not in storage`);
      return { fileName: t.fileName, text, recording: isMedia(t.kind as SourceKind) };
    }),
  );
}

/** The texts of the written files: all but those of audio and video. */
export const writtenTexts = (sources: readonly SourceInput[]) =>
  sources.filter((s) => !s.recording).map((s) => s.text);

/**
 * The Material with its Profile, its saved Digest and its Source texts, without those of skipped
 * files. One D1 batch.
 */
export async function loadInput(env: Env, materialId: string): Promise<MaterialInput> {
  const d = drizzle(env.DB);
  const [[row], texts] = await d.batch([
    d
      .select({ material, language: profile.language, digest: materialDigest.digest })
      .from(material)
      .innerJoin(profile, eq(profile.id, material.profileId))
      .leftJoin(materialDigest, eq(materialDigest.materialId, material.id))
      .where(eq(material.id, materialId)),
    sourceTextsQuery(d, materialId),
  ]);
  if (!row) throw new Error(`Material ${materialId} not found`);
  if (!row.material.playbookEdition)
    throw new Error(`Material ${materialId} has no Playbook edition`);

  const sources = await readSources(env, texts);
  return {
    materialId,
    profileId: row.material.profileId,
    language: languageName(row.language as LanguageCode),
    languageCode: row.language as LanguageCode,
    // A redo goes on with its new Digest, which is not in place yet.
    digestJson: row.material.redoDigest ?? row.digest,
    runId: row.material.processingRunId,
    forced: row.material.forced,
    playbook: await loadPlaybook(env, row.material.playbookEdition),
    sources,
  };
}

/** Every Source text of the Material, whole, in Source order. */
export const sourcesBlock = (sources: SourceInput[]) =>
  "Тексты материала:\n\n" +
  sources.map((s) => `### ${s.fileName}\n\n${s.text.trim()}`).join("\n\n");

export const fill = (template: string, language: string) =>
  template.replaceAll("{{language}}", language);

/**
 * The rule of «Всё равно разобрать» for the Tutor and the Methodologist: nothing of their own. It
 * is from the current Playbook: the edition of an older Material may have no such file.
 */
export const onlyMaterialRule = (language: string) =>
  fill(embeddedPlaybook().file("content/templates/digest-only-material.md"), language);

/**
 * The rule of a retelling for the Tutor: the Source texts hold nothing about the language. It is
 * from the edition of the lesson, which says how a retelling looks; from the current Playbook when
 * that edition has no such file.
 */
export function retellingRule(playbook: Playbook, language: string): string {
  const path = "content/templates/digest-retelling.md";
  return fill((playbook.has(path) ? playbook : embeddedPlaybook()).file(path), language);
}

/** A practice session that pays for calls, and the most tokens one of its answers gets. */
interface SessionPayer {
  workoutId: string;
  maxTokens: number;
}

/** The limit of a practice session pays for no answer to the call, so no model was asked. */
export class SessionLimitReached extends Error {}

/** Who pays for a call: a Material, by its id, or a practice session. */
export type Payer = string | SessionPayer;

/** The Learner can wait for a call of a session, so it gets less time than one of a Processing. */
const SESSION_CALL_TIMEOUT_MS = 2 * 60 * 1000;

/**
 * A call within the session's limit. It is paid for once: only a refusal is tried again. A call
 * that fails for another reason may be billed, so what was taken for it stays.
 */
async function askInSession(
  env: Env,
  model: ModelConfig,
  session: SessionPayer,
  step: ModelStep,
  messages: ChatMessage[],
  options: ChatOptions,
): Promise<string> {
  const call = await reserveSessionCall(env, session.workoutId, {
    step,
    model: model.model,
    // A token is at least one character, so this is never less than what is billed.
    inputTokens: JSON.stringify([messages, options.json]).length,
    maxTokens: session.maxTokens,
  });
  if (!call)
    throw new SessionLimitReached(`The session ${session.workoutId} reached its AI cost limit`);
  try {
    const result = await chat(model, messages, {
      ...options,
      maxTokens: call.maxTokens,
      timeoutMs: options.timeoutMs ?? SESSION_CALL_TIMEOUT_MS,
      retryRefusalsOnly: true,
    });
    // An answer without its usage keeps the cost that was taken for it.
    if (result.inputTokens || result.outputTokens)
      await settleSessionCall(env, call.id, model.model, result.inputTokens, result.outputTokens);
    return result.text;
  } catch (error) {
    if (error instanceof ModelUnavailable && error.refused)
      await settleSessionCall(env, call.id, model.model, 0, 0);
    throw error;
  }
}

/** Calls a model, records the call under its step and adds its cost to who pays for it. */
export async function ask(
  env: Env,
  model: ModelConfig,
  payer: Payer,
  step: ModelStep,
  messages: ChatMessage[],
  options: ChatOptions = {},
): Promise<string> {
  if (typeof payer !== "string") return askInSession(env, model, payer, step, messages, options);
  const result = await chat(model, messages, options);
  await recordCall(env, payer, {
    step,
    model: model.model,
    inputTokens: result.inputTokens,
    outputTokens: result.outputTokens,
    reasoningTokens: result.reasoningTokens,
    costMicroUsd: costMicroUsd(model.model, result.inputTokens, result.outputTokens, result),
  });
  return result.text;
}

/** Everything a writer or a reviewer of a Digest needs to know about the rules. */
export function digestRules(p: Playbook, language: string, prompt: StandardsPrompt): string {
  return [
    p.file("content/templates/digest.md"),
    standardsFor(p, { ...prompt, learnedLanguage: language }),
    `# Запретные слова\n\n${p.checks.forbiddenWords.join(", ")}`,
    `# Глоссарий\n\n${p.file("GLOSSARY.md")}`,
  ].join("\n\n");
}
