// Every model call of a Processing is recorded as a model_call row and added to the Material's
// running total in the same batch, so the two never disagree.
import { asc, desc, eq, inArray, min, sql } from "drizzle-orm";
import { type DrizzleD1Database, drizzle } from "drizzle-orm/d1";
import type {
  MaterialCost,
  ModelRole,
  ModelStep,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { material, modelCall } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";

/** Who calls the model in each step. */
const STEP_ROLE: Readonly<Record<ModelStep, ModelRole>> = {
  split: "tutor",
  reviewSplit: "methodologist",
  digest: "tutor",
  update: "tutor",
  revise: "tutor",
  reviewDigest: "methodologist",
  reviewUpdate: "methodologist",
  textbookEdit: "tutor",
  reviewTextbookEdit: "methodologist",
  chat: "tutor",
  transcribe: "worker",
  vision: "worker",
};

export interface ModelCallRecord {
  step: ModelStep;
  model: string;
  inputTokens?: number;
  outputTokens?: number;
  reasoningTokens?: number;
  audioMinutes?: number;
  costMicroUsd: number;
}

/** Statements that record the calls and add their cost to the Material; run them in one batch. */
export function costStatements(
  d: DrizzleD1Database,
  materialId: string,
  calls: readonly ModelCallRecord[],
) {
  const total = calls.reduce((sum, c) => sum + c.costMicroUsd, 0);
  return [
    ...calls.map((c) =>
      d.insert(modelCall).values({
        id: crypto.randomUUID(),
        materialId,
        role: STEP_ROLE[c.step],
        step: c.step,
        model: c.model,
        inputTokens: c.inputTokens ?? 0,
        outputTokens: c.outputTokens ?? 0,
        reasoningTokens: c.reasoningTokens ?? 0,
        audioMinutes: c.audioMinutes ?? 0,
        costMicroUsd: c.costMicroUsd,
      }),
    ),
    ...(total > 0
      ? [
          d
            .update(material)
            .set({ costMicroUsd: sql`${material.costMicroUsd} + ${total}` })
            .where(eq(material.id, materialId)),
        ]
      : []),
  ];
}

/** Records one call of the Tutor or the Methodologist. */
export async function recordCall(env: Env, materialId: string, call: ModelCallRecord) {
  const d = drizzle(env.DB);
  const [first, ...rest] = costStatements(d, materialId, [call]);
  await d.batch([first!, ...rest]);
}

/** How many of the latest Materials the Team sees; their ids are bound parameters, and D1 takes 100. */
const LATEST_MATERIALS = 50;

/** The latest Materials of every Learner, newest first, with their calls summed by step. */
export async function listCosts(env: Env): Promise<MaterialCost[]> {
  const d = drizzle(env.DB);
  const materials = await d
    .select({
      id: material.id,
      title: material.title,
      createdAt: material.createdAt,
      costMicroUsd: material.costMicroUsd,
    })
    .from(material)
    .orderBy(desc(material.createdAt))
    .limit(LATEST_MATERIALS);
  if (materials.length === 0) return [];
  const rows = await d
    .select({
      materialId: modelCall.materialId,
      step: modelCall.step,
      role: modelCall.role,
      models: sql<string>`group_concat(distinct ${modelCall.model})`,
      calls: sql<number>`count(*)`,
      inputTokens: sql<number>`sum(${modelCall.inputTokens})`,
      outputTokens: sql<number>`sum(${modelCall.outputTokens})`,
      reasoningTokens: sql<number>`sum(${modelCall.reasoningTokens})`,
      audioMinutes: sql<number>`sum(${modelCall.audioMinutes})`,
      costMicroUsd: sql<number>`sum(${modelCall.costMicroUsd})`,
    })
    .from(modelCall)
    .where(
      inArray(
        modelCall.materialId,
        materials.map((m) => m.id),
      ),
    )
    .groupBy(modelCall.materialId, modelCall.step, modelCall.role)
    .orderBy(min(modelCall.createdAt));
  const calls = await d
    .select()
    .from(modelCall)
    .where(
      inArray(
        modelCall.materialId,
        materials.map((m) => m.id),
      ),
    )
    .orderBy(asc(modelCall.createdAt));
  return materials.map((m) => ({
    materialId: m.id,
    ...(m.title ? { title: m.title } : {}),
    createdAt: m.createdAt.toISOString(),
    costMicroUsd: m.costMicroUsd,
    steps: rows
      .filter((r) => r.materialId === m.id)
      .map((r) => ({
        step: r.step as ModelStep,
        role: r.role as ModelRole,
        models: r.models.split(","),
        calls: r.calls,
        inputTokens: r.inputTokens,
        outputTokens: r.outputTokens,
        reasoningTokens: r.reasoningTokens,
        audioMinutes: r.audioMinutes,
        costMicroUsd: r.costMicroUsd,
      })),
    calls: calls
      .filter((c) => c.materialId === m.id)
      .map((c) => ({
        step: c.step as ModelStep,
        role: c.role as ModelRole,
        model: c.model,
        inputTokens: c.inputTokens,
        outputTokens: c.outputTokens,
        reasoningTokens: c.reasoningTokens,
        audioMinutes: c.audioMinutes,
        costMicroUsd: c.costMicroUsd,
        createdAt: c.createdAt.toISOString(),
      })),
  }));
}
