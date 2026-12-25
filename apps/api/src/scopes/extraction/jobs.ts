// Worker jobs (ADR 0003): claim with a lease in D1, complete with a result.
// Job states follow the sourceExtraction machine.
import {
  type PersistedFlow,
  SOURCE_EXTRACTION_VERSION,
  type SourceExtractionContext,
  type SourceExtractionEvent,
  advanceFlow,
  sourceDoneEventType,
  sourceExtraction,
} from "@airepetitor/flows";
import { isMedia } from "@airepetitor/formats";
import { and, asc, eq, inArray, lt, or, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type {
  CompleteJobRequest,
  LanguageCode,
  SourceKind,
  WorkerJob,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import {
  flowTransition,
  job,
  material,
  profile,
  setting,
  source,
  sourceText,
} from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { SOURCE_NOT_PROCESSED } from "../../shared/reasons.ts";
import { type ModelCallRecord, costStatements, usageCostMicroUsd } from "../economy/index.ts";
import { loadPlaybook } from "../playbook/index.ts";
import { objectStoreFor, type Storage } from "../../shared/storage.ts";
import { postMessages } from "../chat/index.ts";
import { noteRedoWarning } from "../../shared/redo.ts";
import { transitionRow } from "../observability/index.ts";
import { processingInstance, runInstance } from "../../shared/instanceId.ts";
import { ASR_PROVIDER_KEY, asrProviderOf } from "./settings.ts";

/** Bump on any breaking change of the claim/complete protocol. */
export const WORKER_PROTOCOL = "4";

const LEASE_PER_MEDIA_HOUR_MS = 30 * 60 * 1000;
const MIN_LEASE_MS = 30 * 60 * 1000;

/** 30 minutes per hour of media by its duration; 30 minutes when the duration is unknown or short. */
function leaseMs(durationSeconds: number | null): number {
  if (!durationSeconds) return MIN_LEASE_MS;
  return Math.max(MIN_LEASE_MS, Math.ceil((durationSeconds / 3600) * LEASE_PER_MEDIA_HOUR_MS));
}

type JobRow = typeof job.$inferSelect;
type SourceRow = typeof source.$inferSelect;

const persisted = (row: JobRow): PersistedFlow<SourceExtractionContext> => ({
  value: row.state,
  context: { attempts: row.attempts, attemptsBase: row.attemptsBase },
  // Neither «Ошибка» nor «extracted» is final: they wait for «Повторить» and «Сделать заново».
  status: row.state === "closed" ? "done" : "active",
});

function step(row: JobRow, event: SourceExtractionEvent) {
  const from = persisted(row);
  const { snapshot } = advanceFlow(sourceExtraction, from, event);
  return { from, to: snapshot as PersistedFlow<SourceExtractionContext> };
}

/** Kinds the worker reads with the vision model (scanned PDF pages and photos). */
const VISION_KINDS: readonly SourceKind[] = ["pdf", "image"];

/** The vision instruction of the Playbook edition this Material's Processing fixed. */
async function visionPrompt(env: Env, materialId: string): Promise<string> {
  const [row] = await drizzle(env.DB)
    .select({ edition: material.playbookEdition })
    .from(material)
    .where(eq(material.id, materialId));
  if (!row?.edition) throw new Error(`Material ${materialId} has no Playbook edition`);
  return (await loadPlaybook(env, row.edition)).file("content/worker/vision.md");
}

const textKey = (materialId: string, sourceId: string) => `texts/${materialId}/${sourceId}.md`;
const audioKey = (materialId: string, sourceId: string) => `audio/${materialId}/${sourceId}.ogg`;

/** The folders of a Material's read texts and converted audio. */
export const readPrefixes = (materialId: string) => [
  `texts/${materialId}/`,
  `audio/${materialId}/`,
];

/**
 * Queues one job per awaited Source: a new job, or a failed one sent back by «Повторить».
 * Idempotent, so a replayed Workflow step is harmless.
 */
export async function enqueueExtraction(
  env: Env,
  materialId: string,
  sourceIds: string[],
): Promise<void> {
  if (sourceIds.length === 0) return;
  const d = drizzle(env.DB);
  const existing = await d.select().from(job).where(inArray(job.id, sourceIds));
  const retried = existing.filter((row) => row.state === "failed");
  await d.batch([
    d
      .update(source)
      .set({ status: "queued" })
      .where(and(eq(source.materialId, materialId), eq(source.status, "uploaded"))),
    ...sourceIds.map((id) =>
      d
        .insert(job)
        .values({ id, materialId, state: "queued", machineVersion: SOURCE_EXTRACTION_VERSION })
        .onConflictDoNothing(),
    ),
    ...retried.flatMap((row) => {
      const { from, to } = step(row, { type: "RETRY" });
      return [
        d
          .update(job)
          .set({
            state: to.value,
            attemptsBase: to.context.attemptsBase,
            leaseExpiresAt: null,
            machineVersion: SOURCE_EXTRACTION_VERSION,
          })
          .where(and(eq(job.id, row.id), eq(job.state, "failed"))),
        d.update(source).set({ status: "queued", errorReason: null }).where(eq(source.id, row.id)),
        d.insert(flowTransition).values(
          transitionRow({
            machine: sourceExtraction,
            materialId,
            sourceId: row.id,
            from,
            to,
            event: "RETRY",
          }),
        ),
      ];
    }),
  ]);
}

/** Sources the Learner sent back with «Повторить»: queued again while their job is still failed. */
export async function sourcesToRetry(env: Env, materialId: string): Promise<string[]> {
  const rows = await drizzle(env.DB)
    .select({ id: source.id })
    .from(source)
    .innerJoin(job, eq(job.id, source.id))
    .where(
      and(eq(source.materialId, materialId), eq(source.status, "queued"), eq(job.state, "failed")),
    );
  return rows.map((r) => r.id);
}

/** Rows of one insert of the transition log: D1 takes at most 100 parameters in a query. */
const LOG_ROWS = 10;

const logInserts = (
  d: ReturnType<typeof drizzle>,
  rows: (typeof flowTransition.$inferInsert)[],
) =>
  Array.from({ length: Math.ceil(rows.length / LOG_ROWS) }, (_, i) =>
    d.insert(flowTransition).values(rows.slice(i * LOG_ROWS, (i + 1) * LOG_ROWS)),
  );

/**
 * «Сделать заново»: every read Source of the Material goes back to the queue, and its old text is
 * dropped. Each statement changes a Source only while its job is «extracted», so a repeat changes
 * nothing.
 */
export async function readAgain(env: Env, materialId: string): Promise<void> {
  const d = drizzle(env.DB);
  const read = and(eq(job.materialId, materialId), eq(job.state, "extracted"));
  const readIds = d.select({ id: job.id }).from(job).where(read);
  const moves = (await d.select().from(job).where(read)).map((row) => ({
    id: row.id,
    ...step(row, { type: "READ_AGAIN" }),
  }));
  const log = moves.map(({ id, from, to }) =>
    transitionRow({
      machine: sourceExtraction,
      materialId,
      sourceId: id,
      from,
      to,
      event: "READ_AGAIN",
    }),
  );
  await d.batch([
    d.delete(sourceText).where(inArray(sourceText.sourceId, readIds)),
    d
      .update(source)
      // The check of the files judges the new text.
      .set({ status: "queued", errorReason: null, relevance: null })
      .where(inArray(source.id, readIds)),
    // After them: the statements above find their Sources by the «extracted» job.
    ...moves.map(({ id, to }) =>
      d
        .update(job)
        .set({
          state: to.value,
          attemptsBase: to.context.attemptsBase,
          leaseExpiresAt: null,
          machineVersion: SOURCE_EXTRACTION_VERSION,
        })
        .where(and(eq(job.id, id), eq(job.state, "extracted"))),
    ),
    ...logInserts(d, log),
  ]);
}

/** The originals of these Sources are deleted: those that were read cannot be read again. */
export async function closeReadSources(env: Env, sourceIds: string[]): Promise<void> {
  const d = drizzle(env.DB);
  const read = and(inArray(job.id, sourceIds), eq(job.state, "extracted"));
  const moves = (await d.select().from(job).where(read)).map((row) => {
    const { from, to } = step(row, { type: "ORIGINAL_DELETED" });
    return transitionRow({
      machine: sourceExtraction,
      materialId: row.materialId,
      sourceId: row.id,
      from,
      to,
      event: "ORIGINAL_DELETED",
    });
  });
  if (moves.length === 0) return;
  await d.batch([
    d.update(job).set({ state: "closed", machineVersion: SOURCE_EXTRACTION_VERSION }).where(read),
    ...logInserts(d, moves),
  ]);
}

/**
 * The Source's result as D1 has it, or null while the job is not finished. Workflow events are
 * buffered, so a repeated wake from before «Повторить» must not count as the new result.
 */
export async function confirmSourceDone(
  env: Env,
  sourceId: string,
): Promise<{ type: "SOURCE_DONE"; sourceId: string; ok: boolean } | null> {
  const [row] = await drizzle(env.DB).select().from(job).where(eq(job.id, sourceId));
  if (row?.state === "extracted" || row?.state === "closed")
    return { type: "SOURCE_DONE", sourceId, ok: true };
  if (row?.state === "failed") return { type: "SOURCE_DONE", sourceId, ok: false };
  return null;
}

/** Where the job of a Source stands: there is none, it waits or runs, or it has its result. */
export async function jobProgress(
  env: Env,
  sourceId: string,
): Promise<"missing" | "unfinished" | "finished"> {
  const [row] = await drizzle(env.DB)
    .select({ state: job.state })
    .from(job)
    .where(eq(job.id, sourceId));
  if (!row) return "missing";
  return row.state === "queued" || row.state === "leased" ? "unfinished" : "finished";
}

/** Wakes the Material's Workflow with one Source's result. */
async function wakeWorkflow(
  env: Env,
  materialId: string,
  sourceId: string,
  ok: boolean,
  /** The Material's stored run id when the caller read it; undefined: look it up. */
  runId?: string | null,
) {
  const instance =
    runId === undefined
      ? await processingInstance(env, materialId)
      : await runInstance(env, materialId, runId);
  await instance.sendEvent({
    type: sourceDoneEventType(sourceId),
    payload: { type: "SOURCE_DONE", sourceId, ok },
  });
}

/** The lease expired once too often: the Source fails and its Workflow learns about it. */
async function failExpired(env: Env, candidate: JobRow, src: SourceRow) {
  const d = drizzle(env.DB);
  const { from, to } = step(candidate, { type: "LEASE_EXPIRED" });
  const taken = await d
    .update(job)
    .set({ state: to.value, leaseExpiresAt: null })
    .where(
      and(
        eq(job.id, candidate.id),
        eq(job.state, candidate.state),
        eq(job.attempts, candidate.attempts),
      ),
    )
    .run();
  if (taken.meta.changes !== 1) return;
  await d.batch([
    d
      .update(source)
      .set({ status: "failed", errorReason: SOURCE_NOT_PROCESSED })
      .where(eq(source.id, src.id)),
    d.insert(flowTransition).values(
      transitionRow({
        machine: sourceExtraction,
        materialId: src.materialId,
        sourceId: src.id,
        from,
        to,
        event: "LEASE_EXPIRED",
      }),
    ),
  ]);
  try {
    await wakeWorkflow(env, src.materialId, src.id, false);
  } catch (error) {
    // Nobody retries this wake; the claim must still go on to the next job.
    console.error("Could not wake the Workflow after the last lease", src.id, error);
  }
}

/** Leases the oldest available job: queued, or leased with an expired lease. */
export async function claimJob(
  env: Env,
  storage: Storage,
  kinds: SourceKind[],
  now = new Date(),
): Promise<WorkerJob | null> {
  if (kinds.length === 0) return null;
  const d = drizzle(env.DB);
  const available = and(
    inArray(source.kind, kinds),
    or(eq(job.state, "queued"), and(eq(job.state, "leased"), lt(job.leaseExpiresAt, now))),
  );

  // A few tries in case another worker takes the same job between select and update,
  // or the oldest job turns out to have used up its leases.
  for (let i = 0; i < 5; i++) {
    // The Profile language and the Team's speech provider come with the same select: no extra call.
    const [found] = await d
      .select({
        job,
        source,
        language: profile.language,
        asrProvider: sql<
          string | null
        >`(select ${setting.value} from ${setting} where ${setting.key} = ${ASR_PROVIDER_KEY})`,
      })
      .from(job)
      .innerJoin(source, eq(source.id, job.id))
      .innerJoin(material, eq(material.id, source.materialId))
      .innerJoin(profile, eq(profile.id, material.profileId))
      .where(available)
      .orderBy(asc(job.createdAt))
      .limit(1);
    if (!found) return null;
    const { job: candidate, source: src, language, asrProvider } = found;

    const expired = candidate.state === "leased";
    const requeued = expired ? step(candidate, { type: "LEASE_EXPIRED" }).to : persisted(candidate);
    if (requeued.value === "failed") {
      await failExpired(env, candidate, src);
      continue;
    }
    const { to } = step({ ...candidate, state: requeued.value }, { type: "CLAIM" });
    const leaseExpiresAt = new Date(now.getTime() + leaseMs(src.durationSeconds));

    const taken = await d
      .update(job)
      .set({ state: to.value, attempts: to.context.attempts, leaseExpiresAt })
      .where(
        and(
          eq(job.id, candidate.id),
          eq(job.state, candidate.state),
          eq(job.attempts, candidate.attempts),
        ),
      )
      .run();
    if (taken.meta.changes !== 1) continue;

    const log = (from: PersistedFlow, toState: PersistedFlow, event: string) =>
      transitionRow({
        machine: sourceExtraction,
        materialId: src.materialId,
        sourceId: src.id,
        from,
        to: toState,
        event,
      });
    const rows = expired
      ? [log(persisted(candidate), requeued, "LEASE_EXPIRED"), log(requeued, to, "CLAIM")]
      : [log(persisted(candidate), to, "CLAIM")];
    await d.batch([
      d.update(source).set({ status: "extracting" }).where(eq(source.id, src.id)),
      d.insert(flowTransition).values(rows),
    ]);

    const kind = src.kind as SourceKind;
    const ttl = Math.ceil(leaseMs(src.durationSeconds) / 1000);
    return {
      jobId: candidate.id,
      sourceId: src.id,
      kind,
      mimeType: src.mimeType,
      fileName: src.fileName,
      size: src.size,
      ...(src.durationSeconds === null ? {} : { durationSeconds: src.durationSeconds }),
      attempt: to.context.attempts,
      leaseExpiresAt: leaseExpiresAt.toISOString(),
      readUrl: await storage.readLink(src.originalKey, ttl),
      writeText: await storage.writeLink(textKey(src.materialId, src.id), "text/markdown", ttl),
      ...(isMedia(kind)
        ? {
            writeAudio: await storage.writeLink(audioKey(src.materialId, src.id), "audio/ogg", ttl),
            language: language as LanguageCode,
            asrProvider: asrProviderOf(asrProvider),
          }
        : {}),
      ...(VISION_KINDS.includes(kind)
        ? { visionPrompt: await visionPrompt(env, src.materialId) }
        : {}),
    };
  }
  return null;
}

export type CompleteResult = "ok" | "notFound" | "conflict" | { badRequest: string };

/** Records the worker's result and wakes the Material's Workflow. */
export async function completeJob(
  env: Env,
  jobId: string,
  body: CompleteJobRequest,
): Promise<CompleteResult> {
  const d = drizzle(env.DB);
  const [found] = await d
    .select({ job, source, runId: material.processingRunId, redo: material.redoState })
    .from(job)
    .innerJoin(source, eq(source.id, job.id))
    .innerJoin(material, eq(material.id, source.materialId))
    .where(eq(job.id, jobId));
  if (!found) return "notFound";
  const { job: row, source: src, runId, redo } = found;

  const ok = body.outcome === "success";
  const wake = () => wakeWorkflow(env, src.materialId, src.id, ok, runId);
  // The note id comes from the job and attempt, so a repeated report writes it once. A redo says
  // nothing while it runs: it keeps the warning for the end.
  const noteFallback = async () => {
    if (!ok || !body.speechFallback) return;
    if (redo) return void (await noteRedoWarning(d, src.materialId, { speechFallback: true }));
    await postMessages(env, src.materialId, `speech-fallback:${jobId}:${body.attempt}`, [
      { kind: "Речь прочитана запасным способом" },
    ]);
  };

  // A retry of a complete that was already recorded: only wake the Workflow again.
  if (row.attempts === body.attempt && row.state === (ok ? "extracted" : "failed")) {
    await noteFallback();
    await wake();
    return "ok";
  }
  if (row.state !== "leased" || row.attempts !== body.attempt) return "conflict";

  if (ok && !body.method) return { badRequest: "method is required on success" };
  if (!ok && !body.reason) return { badRequest: "reason is required on failure" };
  if (ok && !(await objectStoreFor(env).head(textKey(src.materialId, src.id)))) {
    return { badRequest: "Source text was not uploaded" };
  }

  // One transaction, so the job never looks finished without its Source, text and cost.
  const { from, to } = step(row, { type: ok ? "SUCCEED" : "FAIL" });
  await d.batch([
    d
      .update(job)
      .set({ state: to.value, leaseExpiresAt: null })
      .where(and(eq(job.id, jobId), eq(job.state, "leased"), eq(job.attempts, body.attempt))),
    d
      .update(source)
      .set(
        ok
          ? { status: "extracted", errorReason: null }
          : { status: "failed", errorReason: body.reason ?? null },
      )
      .where(eq(source.id, jobId)),
    d.insert(flowTransition).values(
      transitionRow({
        machine: sourceExtraction,
        materialId: src.materialId,
        sourceId: src.id,
        from,
        to,
        event: ok ? "SUCCEED" : "FAIL",
      }),
    ),
    ...costStatements(d, src.materialId, workerCalls(body.usage)),
    ...(ok
      ? [
          d
            .insert(sourceText)
            .values({
              sourceId: src.id,
              textKey: textKey(src.materialId, src.id),
              method: body.method!,
              audioKey: body.audioSaved ? audioKey(src.materialId, src.id) : null,
            })
            .onConflictDoNothing(),
        ]
      : []),
  ]);

  await noteFallback();
  await wake();
  return "ok";
}

/** The worker's report as model calls: a report with audio minutes is a transcription, else vision. */
function workerCalls(usage: CompleteJobRequest["usage"]): ModelCallRecord[] {
  return (usage ?? []).map((u) => ({
    step: u.audioMinutes === undefined ? "vision" : "transcribe",
    model: u.model,
    inputTokens: u.inputTokens ?? 0,
    outputTokens: u.outputTokens ?? 0,
    audioMinutes: u.audioMinutes ?? 0,
    costMicroUsd: usageCostMicroUsd(u),
  }));
}
