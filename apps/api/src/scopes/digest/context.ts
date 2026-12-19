// What the Tutor and the Methodologist read in one Processing: the Material's Source texts,
// the Profile's language and the Playbook edition fixed at the start.
import { asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { StandardsPrompt } from "@airepetitor/formats";
import type {
  LanguageCode,
  ModelStep,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { material, profile, source, sourceText } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { objectStoreFor } from "../../shared/storage.ts";
import { languageName } from "../profiles/index.ts";
import {
  type ChatMessage,
  type ChatOptions,
  type ModelConfig,
  chat,
} from "../../shared/models/chat.ts";
import { type Playbook, loadPlaybook, standardsFor } from "../playbook/index.ts";
import { costMicroUsd, recordCall } from "../economy/index.ts";

export interface SourceInput {
  fileName: string;
  text: string;
}

export interface MaterialInput {
  materialId: string;
  profileId: string;
  language: string;
  /** The Material's Workflow run, which tells one Processing's versions from another's. */
  runId: string | null;
  playbook: Playbook;
  sources: SourceInput[];
}

/** The Material with its Profile and its Source texts are one D1 batch. */
export async function loadInput(env: Env, materialId: string): Promise<MaterialInput> {
  const d = drizzle(env.DB);
  const [[row], texts] = await d.batch([
    d
      .select({ material, language: profile.language })
      .from(material)
      .innerJoin(profile, eq(profile.id, material.profileId))
      .where(eq(material.id, materialId)),
    d
      .select({ fileName: source.fileName, textKey: sourceText.textKey })
      .from(sourceText)
      .innerJoin(source, eq(source.id, sourceText.sourceId))
      .where(eq(source.materialId, materialId))
      .orderBy(asc(source.position)),
  ]);
  if (!row) throw new Error(`Material ${materialId} not found`);
  if (!row.material.playbookEdition)
    throw new Error(`Material ${materialId} has no Playbook edition`);

  const store = objectStoreFor(env);
  const sources = await Promise.all(
    texts.map(async (t) => {
      const text = await store.readText(t.textKey);
      // An empty text would give a Digest of nothing: the step fails, and the Material with it.
      if (text === null) throw new Error(`The text of ${t.fileName} is not in storage`);
      return { fileName: t.fileName, text };
    }),
  );
  return {
    materialId,
    profileId: row.material.profileId,
    language: languageName(row.language as LanguageCode),
    runId: row.material.processingRunId,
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

/** Calls a model, records the call under its step and adds its cost to the Material. */
export async function ask(
  env: Env,
  model: ModelConfig,
  materialId: string,
  step: ModelStep,
  messages: ChatMessage[],
  options: ChatOptions = {},
): Promise<string> {
  const result = await chat(model, messages, options);
  await recordCall(env, materialId, {
    step,
    model: model.model,
    inputTokens: result.inputTokens,
    outputTokens: result.outputTokens,
    reasoningTokens: result.reasoningTokens,
    costMicroUsd: costMicroUsd(model.model, result.inputTokens, result.outputTokens),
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
