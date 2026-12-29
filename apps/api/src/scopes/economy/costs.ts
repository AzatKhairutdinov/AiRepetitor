// Every model call of a Processing is recorded as a model_call row and added to the Material's
// running total in the same batch, so the two never disagree. A call of a practice session is
// recorded as a workout_model_call row, before it is made, so the session keeps its limit. The limit
// holds money for voice apart, so that no recording is refused for money (ADR 0049). The checks of
// one «Домашка» have a limit of their own, kept on its row (ADR 0061).
import { and, asc, desc, eq, inArray, min, sql } from "drizzle-orm";
import { type DrizzleD1Database, drizzle } from "drizzle-orm/d1";
import type {
  MaterialCost,
  ModelRole,
  ModelStep,
  ProcessingVersion,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import {
  dictionaryWord,
  homework,
  material,
  modelCall,
  processingVersion,
  profile,
  workout,
  workoutModelCall,
} from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { audioCostMicroUsd, costMicroUsd, minutePrice, tokenPrice } from "./prices.ts";

/** Who calls the model in each step. */
const STEP_ROLE: Readonly<Record<ModelStep, ModelRole>> = {
  relevance: "tutor",
  split: "tutor",
  reviewSplit: "methodologist",
  digest: "tutor",
  update: "tutor",
  revise: "tutor",
  reviewDigest: "methodologist",
  reviewUpdate: "methodologist",
  collectWords: "tutor",
  reviewWords: "methodologist",
  textbookEdit: "tutor",
  reviewTextbookEdit: "methodologist",
  chat: "tutor",
  transcribe: "worker",
  vision: "worker",
  keyPhrases: "tutor",
  moveWords: "tutor",
  sortWords: "tutor",
  verbForms: "tutor",
  partsOfSpeech: "tutor",
  verbMeaning: "tutor",
  ruleTenses: "tutor",
  writeVerbExamples: "tutor",
  reviewVerbExamples: "methodologist",
  writeRuleTasks: "tutor",
  reviewRuleTasks: "methodologist",
  writeSentences: "tutor",
  reviewSentences: "methodologist",
  judgeAnswer: "tutor",
  writeReplies: "tutor",
  reviewReplies: "methodologist",
  judgeReply: "tutor",
  judgeTranslation: "tutor",
  recognizeSpeech: "tutor",
  describeWords: "tutor",
  reviewDescriptions: "methodologist",
  describePictures: "tutor",
  drawPicture: "tutor",
  checkPicture: "methodologist",
  writeHomework: "tutor",
  checkHomework: "tutor",
  checkRule: "tutor",
  checkNorm: "tutor",
  translateWord: "tutor",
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

/** What the recorded calls of one step have cost the Learner who owns this Profile. */
export async function learnerStepCostMicroUsd(
  env: Env,
  profileId: string,
  step: ModelStep,
): Promise<number> {
  const d = drizzle(env.DB);
  const owner = d.select({ id: profile.userId }).from(profile).where(eq(profile.id, profileId));
  const [row] = await d
    .select({ cost: sql<number>`coalesce(sum(${modelCall.costMicroUsd}), 0)` })
    .from(modelCall)
    .innerJoin(material, eq(material.id, modelCall.materialId))
    .innerJoin(profile, eq(profile.id, material.profileId))
    .where(and(eq(modelCall.step, step), inArray(profile.userId, owner)));
  return row!.cost;
}

/**
 * The most tokens, up to `maxTokens`, that the answer of a call can get while the call costs no
 * more than this money. None when the model has no price: then no limit can be kept.
 */
export function tokensWithin(
  model: string,
  inputTokens: number,
  microUsd: number,
  maxTokens: number,
): number {
  const price = tokenPrice(model);
  if (!price) return 0;
  const free = microUsd - price.input * inputTokens;
  return Math.max(0, Math.min(maxTokens, Math.floor(free / price.output)));
}

/** The AI work of one practice session stays within $0.035, whatever its length. */
const SESSION_LIMIT_MICRO_USD = 35_000;

/** Fewer tokens than this hold no answer, so the model is not called. */
const MIN_ANSWER_TOKENS = 1_000;

/**
 * Room of the limit that only the judgement of an answer can take. So a preparation that runs does
 * not leave the Learner who answers meanwhile without the model.
 */
const JUDGEMENT_ROOM_MICRO_USD = 3_000;

/** The calls of voice: a recording is recognised, and what was said or written instead is checked. */
const VOICE_STEPS: readonly ModelStep[] = ["recognizeSpeech", "judgeReply", "judgeTranslation"];
/** One voice task: 30 seconds of recognition (100) and one check (500). */
const VOICE_TASK_MICRO_USD = 600;
/** Held beyond the tasks, so the check of the last one still fits: it is reserved before it is made. */
const VOICE_SPARE_MICRO_USD = 1_200;

/** The most voice tasks of a session of this many minutes: 5, 15 and 30 for 10, 30 and 60. */
export const voiceTasksOf = (minutes: number) => minutes / 2;

/** A call of a session before it is made. */
interface SessionCall {
  step: ModelStep;
  model: string;
  inputTokens: number;
  maxTokens: number;
}

/** What the session has spent or taken so far, in SQL; of these steps only, when some are given. */
const spentBy = (workoutId: string, steps?: readonly ModelStep[]) =>
  sql`(select coalesce(sum(${workoutModelCall.costMicroUsd}), 0)
  from ${workoutModelCall} where ${and(
    eq(workoutModelCall.workoutId, workoutId),
    steps && inArray(workoutModelCall.step, [...steps]),
  )})`;

/**
 * The money for voice that the session has not spent on it yet, in SQL. The session holds money for
 * `voiceTasksOf` its length only while the Profile has a word to say.
 */
function voiceHeld(workoutId: string) {
  // As `voiceTasksOf`: one task for every two minutes.
  const held = sql`(select ${workout.minutes} / 2 * ${VOICE_TASK_MICRO_USD}
      + ${VOICE_SPARE_MICRO_USD}
    from ${workout} where ${workout.id} = ${workoutId} and exists (select 1 from ${dictionaryWord}
      where ${dictionaryWord.profileId} = ${workout.profileId} and ${dictionaryWord.knownAt} is null))`;
  return sql`max(0, coalesce(${held}, 0) - ${spentBy(workoutId, VOICE_STEPS)})`;
}

/**
 * The part of the session's limit that calls of this step can take, in SQL. Voice takes all of it.
 * The judgement of a written answer leaves the voice money that is not spent yet, and the rest of the
 * work also leaves room for that judgement.
 */
function limitOf(workoutId: string, step: ModelStep) {
  if (VOICE_STEPS.includes(step)) return sql`${SESSION_LIMIT_MICRO_USD}`;
  const room = step === "judgeAnswer" ? 0 : JUDGEMENT_ROOM_MICRO_USD;
  return sql`(${SESSION_LIMIT_MICRO_USD - room} - ${voiceHeld(workoutId)})`;
}

/** What the limit of the session still pays for calls of this step, in millionths of a dollar. */
export async function sessionMoneyLeft(
  env: Env,
  workoutId: string,
  step: ModelStep,
): Promise<number> {
  const [row] = await drizzle(env.DB).all<{ left: number }>(
    sql`select ${limitOf(workoutId, step)} - ${spentBy(workoutId)} as "left"`,
  );
  return row!.left;
}

/**
 * The most tokens the answer of this call can get with this money, up to `maxTokens`. Nothing when
 * the money pays for no answer, or when the model has no price.
 */
function answerRoom(call: SessionCall, microUsd: number) {
  const maxTokens = tokensWithin(call.model, call.inputTokens, microUsd, call.maxTokens);
  return maxTokens < MIN_ANSWER_TOKENS ? null : maxTokens;
}

/** Whether the limit of the session still pays for this call. */
export const sessionPays = async (env: Env, workoutId: string, call: SessionCall) =>
  answerRoom(call, await sessionMoneyLeft(env, workoutId, call.step)) !== null;

/** Whether the limit of the session still pays for one recording and then the check of it. */
export async function sessionPaysRecording(
  env: Env,
  workoutId: string,
  { model, minutes }: AudioCall,
  check: SessionCall,
): Promise<boolean> {
  if (minutePrice(model) === undefined) return false;
  const left = await sessionMoneyLeft(env, workoutId, check.step);
  return answerRoom(check, left - audioCostMicroUsd(model, minutes)) !== null;
}

/**
 * The most tokens the answer of a writing gets, up to its `maxTokens`, while the limit of the session
 * still pays for the review of what it writes. `review.maxTokens` is what that answer takes. Nothing
 * when the writer would get fewer than `needed`: then the session writes less.
 */
export async function sessionRoomBeforeReview(
  env: Env,
  workoutId: string,
  writer: SessionCall,
  needed: number,
  review: SessionCall,
): Promise<number | null> {
  const left = await sessionMoneyLeft(env, workoutId, writer.step);
  const kept = costMicroUsd(
    review.model,
    review.inputTokens,
    Math.max(MIN_ANSWER_TOKENS, review.maxTokens),
  );
  const maxTokens = tokensWithin(writer.model, writer.inputTokens, left - kept, writer.maxTokens);
  return maxTokens < Math.max(MIN_ANSWER_TOKENS, needed) ? null : maxTokens;
}

/**
 * Takes the most a call of a session can cost out of the session's limit, before the call. The
 * answer gets as much room as the limit still pays for, up to `maxTokens`. Returns nothing when
 * the limit pays for no answer, or when the model has no price. `settleSessionCall` then writes
 * what the call really cost.
 */
export async function reserveSessionCall(
  env: Env,
  workoutId: string,
  call: SessionCall,
): Promise<{ id: string; maxTokens: number } | null> {
  const maxTokens = answerRoom(call, await sessionMoneyLeft(env, workoutId, call.step));
  if (maxTokens === null) return null;
  const id = crypto.randomUUID();
  const cost = costMicroUsd(call.model, call.inputTokens, maxTokens);
  // One statement checks and takes, so two calls at once cannot share the same money.
  const taken = await drizzle(env.DB).run(sql`
    insert into ${workoutModelCall}
      (id, workout_id, role, step, model, input_tokens, output_tokens, cost_micro_usd)
    select ${id}, ${workoutId}, ${STEP_ROLE[call.step]}, ${call.step}, ${call.model},
      ${call.inputTokens}, ${maxTokens}, ${cost}
    where ${spentBy(workoutId)} + ${cost} <= ${limitOf(workoutId, call.step)}`);
  return taken.meta.changes ? { id, maxTokens } : null;
}

/** Writes the tokens and the cost of a call of a session in place of what was taken for it. */
export async function settleSessionCall(
  env: Env,
  id: string,
  model: string,
  inputTokens: number,
  outputTokens: number,
) {
  await drizzle(env.DB)
    .update(workoutModelCall)
    .set({
      inputTokens,
      outputTokens,
      costMicroUsd: costMicroUsd(model, inputTokens, outputTokens),
    })
    .where(eq(workoutModelCall.id, id));
}

/** A call of a session that hears a recording, before it is made. */
interface AudioCall {
  step: ModelStep;
  model: string;
  /** The longest the recording can be. */
  minutes: number;
}

/**
 * Takes the cost of the longest recording out of the session's limit, before the call. The limit is
 * not checked here: the session offers a recording only when `sessionPaysRecording`, and then does
 * not refuse it. Returns nothing when the model has no price. `settleAudioCall` then writes the real
 * length and what it cost.
 */
export async function reserveAudioCall(
  env: Env,
  workoutId: string,
  { step, model, minutes }: AudioCall,
): Promise<{ id: string } | null> {
  if (minutePrice(model) === undefined) return null;
  const id = crypto.randomUUID();
  await drizzle(env.DB)
    .insert(workoutModelCall)
    .values({
      id,
      workoutId,
      role: STEP_ROLE[step],
      step,
      model,
      audioMinutes: minutes,
      costMicroUsd: audioCostMicroUsd(model, minutes),
    });
  return { id };
}

/** Writes the length and the cost of a speech call in place of what was taken for it. */
export async function settleAudioCall(env: Env, id: string, model: string, minutes: number) {
  await drizzle(env.DB)
    .update(workoutModelCall)
    .set({ audioMinutes: minutes, costMicroUsd: audioCostMicroUsd(model, minutes) })
    .where(eq(workoutModelCall.id, id));
}

/** All checks of one «Домашка» stay within $0.02 (request 4c9ccfc0). */
const HOMEWORK_CHECKS_LIMIT_MICRO_USD = 20_000;

/** What the limit of a homework's checks still pays for, in millionths of a dollar. */
export async function homeworkCheckMoneyLeft(env: Env, materialId: string): Promise<number> {
  const [row] = await drizzle(env.DB)
    .select({ spent: homework.checkCostMicroUsd })
    .from(homework)
    .where(eq(homework.materialId, materialId));
  return Math.max(0, HOMEWORK_CHECKS_LIMIT_MICRO_USD - (row?.spent ?? 0));
}

/**
 * Takes the most a check of a homework can cost out of its limit, before the call. The answer gets
 * as much room as the limit still pays for, up to `maxTokens`. Returns nothing when the limit pays
 * for no answer, or when the model has no price. `settleHomeworkCheck` then writes what it cost.
 */
export async function reserveHomeworkCheck(
  env: Env,
  materialId: string,
  call: SessionCall,
): Promise<{ maxTokens: number; heldMicroUsd: number } | null> {
  const maxTokens = answerRoom(call, await homeworkCheckMoneyLeft(env, materialId));
  if (maxTokens === null) return null;
  const heldMicroUsd = costMicroUsd(call.model, call.inputTokens, maxTokens);
  // One statement checks and takes, so two checks at once cannot share the same money.
  const taken = await drizzle(env.DB).run(sql`
    update ${homework} set check_cost_micro_usd = check_cost_micro_usd + ${heldMicroUsd}
    where material_id = ${materialId}
      and check_cost_micro_usd + ${heldMicroUsd} <= ${HOMEWORK_CHECKS_LIMIT_MICRO_USD}`);
  return taken.meta.changes ? { maxTokens, heldMicroUsd } : null;
}

/**
 * Records a check of a homework under its lesson, and puts its real cost in place of what was taken
 * for it. Without a call, the provider refused: nothing was paid, and the money is free again.
 */
export async function settleHomeworkCheck(
  env: Env,
  materialId: string,
  heldMicroUsd: number,
  call: ModelCallRecord | null,
) {
  const d = drizzle(env.DB);
  const extra = (call?.costMicroUsd ?? 0) - heldMicroUsd;
  const settle = d
    .update(homework)
    .set({ checkCostMicroUsd: sql`${homework.checkCostMicroUsd} + ${extra}` })
    .where(eq(homework.materialId, materialId));
  await d.batch([settle, ...(call ? costStatements(d, materialId, [call]) : [])]);
}

/** How many of the latest Materials the Team sees; their ids are bound parameters, and D1 takes 100. */
const LATEST_MATERIALS = 50;

/**
 * The versions of the latest run of each flow, per Material: the run whose newest version is the
 * newest. Rows come without their content; they are in the order of their rounds.
 */
function latestVersions(
  rows: readonly {
    materialId: string;
    run: string;
    flow: ProcessingVersion["flow"];
    round: number;
    score: number;
    accepted: boolean;
    chosen: boolean;
    createdAt: Date;
  }[],
): Map<string, ProcessingVersion[]> {
  const newest = new Map<string, (typeof rows)[number]>();
  for (const r of rows) {
    const key = `${r.materialId}:${r.flow}`;
    const seen = newest.get(key);
    if (!seen || r.createdAt >= seen.createdAt) newest.set(key, r);
  }
  const byMaterial = new Map<string, ProcessingVersion[]>();
  for (const r of rows) {
    if (newest.get(`${r.materialId}:${r.flow}`)?.run !== r.run) continue;
    const list = byMaterial.get(r.materialId) ?? [];
    list.push({
      flow: r.flow,
      round: r.round,
      score: r.score,
      accepted: r.accepted,
      chosen: r.chosen,
    });
    byMaterial.set(r.materialId, list);
  }
  // The Digest comes first, then each flow's rounds in order.
  for (const list of byMaterial.values())
    list.sort((a, b) => (a.flow === b.flow ? a.round - b.round : a.flow === "digest" ? -1 : 1));
  return byMaterial;
}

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
  const versions = latestVersions(
    await d
      .select({
        materialId: processingVersion.materialId,
        run: processingVersion.run,
        flow: processingVersion.flow,
        round: processingVersion.round,
        score: processingVersion.score,
        accepted: processingVersion.accepted,
        chosen: processingVersion.chosen,
        createdAt: processingVersion.createdAt,
      })
      .from(processingVersion)
      .where(
        inArray(
          processingVersion.materialId,
          materials.map((m) => m.id),
        ),
      ),
  );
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
    versions: versions.get(m.id) ?? [],
  }));
}
