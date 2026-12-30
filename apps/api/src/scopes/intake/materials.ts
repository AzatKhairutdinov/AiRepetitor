import { checkFile } from "@airepetitor/formats";
import {
  MATERIAL_PROCESSING_VERSION,
  RETRY_EVENT_TYPE,
  type MaterialProcessingContext,
  type PersistedFlow,
  advanceFlow,
  materialProcessing,
} from "@airepetitor/flows";
import { and, asc, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { type DrizzleD1Database, drizzle } from "drizzle-orm/d1";
import type {
  CreateMaterialRequest,
  CreatedMaterial,
  Digest,
  Material,
  MaterialStatus,
  MaterialSummary,
  MessageList,
  Source,
  SourceKind,
  SignUploadRequest,
  SignedUpload,
  SourceStatus,
  TextbookStatus,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import {
  classroom,
  material,
  materialDigest,
  materialFlow,
  message,
  profile,
  source,
} from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import {
  NOTEBOOK_READ_ONLY,
  REDO_ORIGINAL_GONE,
  UPLOAD_INTERRUPTED,
} from "../../shared/reasons.ts";
import { processingInstance } from "../../shared/instanceId.ts";
import { objectStoreFor, s3Settings, type Storage, type UploadCall } from "../../shared/storage.ts";
import { postMessages } from "../chat/index.ts";
import { readDigest } from "../digest/index.ts";
import { runIsAlive, startQueuedMaterials, startResumedRun } from "../orchestration/index.ts";
import { classLessonsClosed, openDigestFixes } from "../textbook/index.ts";

/** A write link outlives a slow 1 GB upload. */
const WRITE_LINK_TTL_SECONDS = 6 * 60 * 60;
/** A signed call of an upload in parts is used at once, so it expires soon. */
const SIGN_TTL_SECONDS = 60 * 60;
/** An upload that is not confirmed this long after creation counts as interrupted. */
const UPLOAD_TIMEOUT_MS = 2 * 60 * 60 * 1000;
/** S3 numbers the parts of an upload from 1 to 10 000. */
const MAX_PART_NUMBER = 10_000;

/** Where the originals of a Material are stored, each under the id of its Source. */
export const originalsPrefix = (materialId: string) => `originals/${materialId}/`;

type MaterialRow = typeof material.$inferSelect;
type SourceRow = typeof source.$inferSelect;

const toSummary = (row: MaterialRow): MaterialSummary => ({
  id: row.id,
  profileId: row.profileId,
  ...(row.title ? { title: row.title } : {}),
  status: row.status as MaterialStatus,
  ...(row.textbookStatus ? { textbookStatus: row.textbookStatus as TextbookStatus } : {}),
  createdAt: row.createdAt.toISOString(),
});

const toSource = (row: SourceRow): Source => ({
  id: row.id,
  fileName: row.fileName,
  kind: row.kind as SourceKind,
  mimeType: row.mimeType,
  size: row.size,
  ...(row.durationSeconds === null ? {} : { durationSeconds: row.durationSeconds }),
  status: row.status as SourceStatus,
  ...(row.errorReason ? { errorReason: row.errorReason } : {}),
});

const db = (env: Env) => drizzle(env.DB);

async function ownsProfile(d: DrizzleD1Database, userId: string, profileId: string) {
  const [row] = await d
    .select({ readOnly: profile.readOnly, classTutorId: classroom.tutorId })
    .from(profile)
    .leftJoin(classroom, eq(classroom.id, profile.classroomId))
    .where(and(eq(profile.id, profileId), eq(profile.userId, userId)));
  return row;
}

/**
 * Whether this notebook of the user is that of a class they learn in: its lessons come from the
 * Tutor, so the learner adds none and makes none again.
 */
export async function learnsIn(d: DrizzleD1Database, userId: string, profileId: string) {
  const owned = await ownsProfile(d, userId, profileId);
  return !!owned?.classTutorId && owned.classTutorId !== userId;
}

/** A read-only notebook takes no change: no lesson comes, goes or runs again in it. */
export async function isReadOnly(d: DrizzleD1Database, profileId: string) {
  const [row] = await d
    .select({ readOnly: profile.readOnly })
    .from(profile)
    .where(eq(profile.id, profileId));
  return !!row?.readOnly;
}

/** The Material if it belongs to this Learner; someone else's looks the same as a missing one. */
export async function ownedMaterial(d: DrizzleD1Database, userId: string, materialId: string) {
  const [row] = await d
    .select({ material })
    .from(material)
    .innerJoin(profile, eq(profile.id, material.profileId))
    .where(and(eq(material.id, materialId), eq(profile.userId, userId)));
  return row?.material ?? null;
}

/** What the Learner sees of «Сделать заново»; a deleted original rules out a new one. */
function redoView(
  row: MaterialRow,
  sources: SourceRow[],
): Pick<Material, "redoState" | "redoErrorReason" | "redoBlockedReason"> {
  return {
    ...(row.redoState ? { redoState: row.redoState === "failed" ? "failed" : "running" } : {}),
    ...(row.redoState === "failed" && row.redoReason ? { redoErrorReason: row.redoReason } : {}),
    ...(sources.some((s) => s.originalDeletedAt) ? { redoBlockedReason: REDO_ORIGINAL_GONE } : {}),
  };
}

async function withSources(d: DrizzleD1Database, row: MaterialRow): Promise<Material> {
  const sources = await d
    .select()
    .from(source)
    .where(eq(source.materialId, row.id))
    .orderBy(asc(source.position));
  return {
    ...toSummary(row),
    ...(row.errorReason ? { errorReason: row.errorReason } : {}),
    ...(row.wordsError ? { wordsErrorReason: row.wordsError } : {}),
    ...redoView(row, sources),
    sources: sources.map(toSource),
  };
}

/**
 * Fails the Materials of the Profile, or the one Material, that were still uploading when the
 * time ran out: the browser closed or the network broke, and no timer runs in production, so the
 * reads do it. Only a Material still «загружается» changes, so a confirm that came first wins.
 */
async function failStaleUploads(
  d: DrizzleD1Database,
  scope: { profileId: string } | { materialId: string },
) {
  const stale = [
    eq(material.status, "uploading"),
    lt(material.createdAt, new Date(Date.now() - UPLOAD_TIMEOUT_MS)),
    "materialId" in scope
      ? eq(material.id, scope.materialId)
      : eq(material.profileId, scope.profileId),
  ];
  const failed = await d
    .update(material)
    .set({ status: "failed", errorReason: UPLOAD_INTERRUPTED })
    .where(and(...stale))
    .returning({ id: material.id });
  if (failed.length === 0) return;
  await d
    .update(source)
    .set({ status: "failed" })
    .where(
      and(
        inArray(
          source.materialId,
          failed.map((f) => f.id),
        ),
        eq(source.status, "uploading"),
      ),
    );
}

export async function listMaterials(env: Env, userId: string, profileId: string) {
  const d = db(env);
  if (!(await ownsProfile(d, userId, profileId))) return null;
  await failStaleUploads(d, { profileId });
  const rows = await d
    .select({
      material,
      // The database counts the blocks, so the list reads and parses no Digest.
      blockCount: sql<number | null>`json_array_length(${materialDigest.digest}, '$.blocks')`,
    })
    .from(material)
    .leftJoin(materialDigest, eq(materialDigest.materialId, material.id))
    .where(eq(material.profileId, profileId))
    .orderBy(desc(material.createdAt));
  return rows.map(({ material: row, blockCount }) => ({
    ...toSummary(row),
    ...(blockCount === null ? {} : { blockCount }),
  }));
}

export async function getMaterial(env: Env, userId: string, materialId: string) {
  const d = db(env);
  if (!(await ownedMaterial(d, userId, materialId))) return null;
  await failStaleUploads(d, { materialId });
  const row = await ownedMaterial(d, userId, materialId);
  if (!row) return null;
  const isClosed = await classLessonsClosed(env, row.profileId);
  return { ...(await withSources(d, row)), ...(isClosed([row.id]) && { closed: true }) };
}

/** The Digest of an owned Material; null when the Material is not the user's or has none yet. */
export async function getDigest(
  env: Env,
  userId: string,
  materialId: string,
): Promise<Digest | null> {
  const d = db(env);
  if (!(await ownedMaterial(d, userId, materialId))) return null;
  const digest = await storedDigest(env, materialId);
  if (!digest) return null;
  const openFixes = await openDigestFixes(env, materialId);
  return Object.keys(openFixes).length ? { ...digest, openFixes } : digest;
}

/** The saved Digest of a Material, or null before Processing saved one. */
export async function storedDigest(env: Env, materialId: string): Promise<Digest | null> {
  const [row] = await db(env)
    .select({ digest: materialDigest.digest })
    .from(materialDigest)
    .where(eq(materialDigest.materialId, materialId));
  return row ? readDigest(row.digest) : null;
}

/** The Chat of an owned Material, oldest first; null when the Material is not the user's. */
export async function listMessages(
  env: Env,
  userId: string,
  materialId: string,
): Promise<MessageList | null> {
  const d = db(env);
  if (!(await ownedMaterial(d, userId, materialId))) return null;
  const rows = await d
    .select()
    .from(message)
    .where(eq(message.materialId, materialId))
    .orderBy(asc(message.createdAt), asc(message.id));
  return {
    items: rows.map((r) => ({
      id: r.id,
      author: r.author,
      text: r.text,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}

export type CreateResult =
  | { ok: true; created: CreatedMaterial }
  | { ok: false; error: "notFound" }
  | { ok: false; error: "readOnly" }
  | { ok: false; error: "classNotebook" }
  | { ok: false; error: "badRequest"; message: string };

export async function createMaterial(
  env: Env,
  storage: Storage,
  userId: string,
  profileId: string,
  request: CreateMaterialRequest,
): Promise<CreateResult> {
  const d = db(env);
  const owned = await ownsProfile(d, userId, profileId);
  if (!owned) return { ok: false, error: "notFound" };
  if (owned.readOnly) return { ok: false, error: "readOnly" };
  if (owned.classTutorId && owned.classTutorId !== userId) {
    return { ok: false, error: "classNotebook" };
  }
  if (request.sources.length === 0) {
    return { ok: false, error: "badRequest", message: "Добавьте хотя бы один файл" };
  }

  const materialId = crypto.randomUUID();
  const rows: (typeof source.$inferInsert)[] = [];
  for (const [position, file] of request.sources.entries()) {
    const verdict = checkFile(file);
    if (!verdict.ok) {
      return { ok: false, error: "badRequest", message: `${file.fileName}: ${verdict.reason}` };
    }
    const id = crypto.randomUUID();
    rows.push({
      id,
      materialId,
      position,
      fileName: file.fileName,
      kind: verdict.kind,
      mimeType: file.mimeType || "application/octet-stream",
      size: file.size,
      durationSeconds: file.durationSeconds ?? null,
      status: "uploading",
      originalKey: `${originalsPrefix(materialId)}${id}`,
    });
  }

  const title = request.title?.trim() || null;
  await d.batch([
    d.insert(material).values({ id: materialId, profileId, title, status: "uploading" }),
    ...rows.map((row) => d.insert(source).values(row)),
  ]);
  // The files the window left out: one fixed line each, so the Learner sees what was not taken.
  await postMessages(
    env,
    materialId,
    "skipped",
    (request.skipped ?? []).map(({ fileName, reason }) => ({
      kind: "Пропущен файл",
      fileName,
      reason,
    })),
  );

  const multipart = s3Settings(env) !== null;
  const uploads = await Promise.all(
    rows.map(async (row) => ({
      sourceId: row.id,
      ...(await storage.writeLink(row.originalKey, row.mimeType, WRITE_LINK_TTL_SECONDS)),
      multipart,
    })),
  );
  const [created] = await d.select().from(material).where(eq(material.id, materialId));
  return { ok: true, created: { material: await withSources(d, created!), uploads } };
}

export type SignUploadResult =
  | { ok: true; signed: SignedUpload }
  | { ok: false; error: "notFound" }
  | { ok: false; error: "badRequest"; message: string };

/** The call to sign, from the request; null when an upload id or a part number it needs is missing. */
function uploadCall(request: SignUploadRequest, contentType: string): UploadCall | null {
  const { operation, uploadId, partNumber } = request;
  if (operation === "create") return { operation, contentType };
  if (!uploadId) return null;
  if (operation !== "uploadPart") return { operation, uploadId };
  const valid = partNumber !== undefined && partNumber >= 1 && partNumber <= MAX_PART_NUMBER;
  return valid ? { operation, uploadId, partNumber } : null;
}

/**
 * Signs one call of the upload in parts of one file for the plugin of the upload window. The link is
 * for the file of this source of the Learner's Material only, and it expires soon. The plugin makes
 * the call to the S3 server itself, so the API never sees the bytes.
 */
export async function signUpload(
  env: Env,
  storage: Storage,
  userId: string,
  materialId: string,
  sourceId: string,
  request: SignUploadRequest,
): Promise<SignUploadResult> {
  const d = db(env);
  const row = await ownedMaterial(d, userId, materialId);
  if (!row) return { ok: false, error: "notFound" };
  const [file] = await d
    .select()
    .from(source)
    .where(and(eq(source.id, sourceId), eq(source.materialId, materialId)));
  if (!file) return { ok: false, error: "notFound" };
  if (row.status !== "uploading") {
    return { ok: false, error: "badRequest", message: "Материал уже загружен" };
  }
  if (!s3Settings(env)) {
    return { ok: false, error: "badRequest", message: "Хранилище не принимает файл по частям" };
  }
  const call = uploadCall(request, file.mimeType);
  if (!call) return { ok: false, error: "badRequest", message: "Не хватает данных для загрузки" };
  return { ok: true, signed: await storage.signUpload(file.originalKey, call, SIGN_TTL_SECONDS) };
}

export type ConfirmResult =
  | { ok: true; material: Material }
  | { ok: false; error: "notFound" }
  | { ok: false; error: "badRequest"; message: string };

/** Marks the Material uploaded once every original is in storage with the declared size. */
export async function confirmUpload(
  env: Env,
  userId: string,
  materialId: string,
): Promise<ConfirmResult> {
  const d = db(env);
  const row = await ownedMaterial(d, userId, materialId);
  if (!row) return { ok: false, error: "notFound" };
  if (row.status !== "uploading") return { ok: true, material: await withSources(d, row) };

  const sources = await d.select().from(source).where(eq(source.materialId, materialId));
  const store = objectStoreFor(env);
  for (const s of sources) {
    if ((await store.head(s.originalKey))?.size !== s.size) {
      // A delete meanwhile takes the files away: then the Material is gone, not short of a file.
      if (!(await ownedMaterial(d, userId, materialId))) return { ok: false, error: "notFound" };
      return {
        ok: false,
        error: "badRequest",
        message: `Файл ${s.fileName} не загрузился до конца`,
      };
    }
  }
  // Uploaded, then Processing starts; the Material takes its place in the Textbook queue now. Only
  // a Material still «загружается» moves: a delete or another confirm may have come first.
  const uploading = and(eq(material.id, materialId), eq(material.status, "uploading"));
  const [, moved] = await d.batch([
    d
      .update(source)
      .set({ status: "uploaded" })
      .where(
        inArray(source.materialId, d.select({ id: material.id }).from(material).where(uploading)),
      ),
    d
      .update(material)
      .set({ status: "queued", textbookStatus: "pending", textbookQueuedAt: new Date() })
      .where(uploading)
      .returning({ id: material.id }),
  ]);
  if (moved.length === 1) {
    try {
      await startQueuedMaterials(env, row.profileId);
    } catch (error) {
      // The Material stays queued; the next upload or finish in this Profile starts it.
      console.error("Could not start processing", row.id, error);
    }
  }
  return currentMaterial(d, materialId);
}

export type RetryResult =
  | { ok: true; material: Material }
  | { ok: false; error: "notFound" }
  | { ok: false; error: "conflict"; message: string };

const NOT_FAILED = "Повторить можно, только когда Материал в ошибке";
const ORIGINAL_GONE = "Оригинал файла уже удалён, загрузите его ещё раз";

/**
 * The Processing snapshot when it waits in «Ошибка» for «Повторить», else null. A flow stored
 * by an older machine version ended for good in «Ошибка» and cannot be woken.
 */
export async function waitingFlow(d: DrizzleD1Database, row: MaterialRow) {
  const [flow] = await d.select().from(materialFlow).where(eq(materialFlow.materialId, row.id));
  if (!flow || flow.machineVersion !== MATERIAL_PROCESSING_VERSION) return null;
  const snapshot = JSON.parse(flow.snapshot) as PersistedFlow<MaterialProcessingContext>;
  return snapshot.value === "failed" ? snapshot : null;
}

/**
 * Whether the Processing of the Material stopped before its first saved step: there is no flow to
 * go on from, so «Повторить» starts it from the beginning. An upload that stopped halfway has no
 * file to read.
 */
async function neverStarted(d: DrizzleD1Database, row: MaterialRow) {
  if (row.errorReason === UPLOAD_INTERRUPTED) return false;
  const [flow] = await d
    .select({ materialId: materialFlow.materialId })
    .from(materialFlow)
    .where(eq(materialFlow.materialId, row.id));
  return !flow;
}

/**
 * Asks the machine what «Повторить» does and, if it goes on, marks the Sources it re-extracts,
 * queues the Material again and wakes its waiting Workflow. The Material takes its place in the
 * Textbook queue again. The Workflow sends the same RETRY again, with the Sources marked here.
 * A Material that never started has no machine to ask: it is queued to start from the beginning.
 */
async function retry(
  env: Env,
  d: DrizzleD1Database,
  row: MaterialRow,
  sourceIds: string[] | undefined,
): Promise<RetryResult> {
  if (row.status === "failed" && !sourceIds && (await neverStarted(d, row))) {
    return queueAgain(env, d, row, []);
  }
  const flow = row.status === "failed" ? await waitingFlow(d, row) : null;
  if (!flow) return { ok: false, error: "conflict", message: NOT_FAILED };
  const preview = advanceFlow(materialProcessing, flow, { type: "RETRY", sourceIds });
  if (preview.snapshot.value === "failed") {
    return { ok: false, error: "conflict", message: NOT_FAILED };
  }
  const reextract =
    preview.snapshot.value === "extracting"
      ? (preview.snapshot.context as MaterialProcessingContext).awaiting
      : [];
  if (sourceIds && reextract.length === 0) {
    return {
      ok: false,
      error: "conflict",
      message:
        "Конспект уже пишется по прочитанным файлам, этот в него не попадёт. Нажмите «Повторить» у Материала",
    };
  }
  return queueAgain(env, d, row, reextract);
}

/** Queues a Material in «Ошибка» again, with the Sources to read again, and starts the queue. */
async function queueAgain(
  env: Env,
  d: DrizzleD1Database,
  row: MaterialRow,
  reextract: string[],
): Promise<RetryResult> {
  await d.batch([
    d
      .update(material)
      .set({
        status: "queued",
        errorReason: null,
        textbookStatus: "pending",
      })
      .where(eq(material.id, row.id)),
    ...(reextract.length > 0
      ? [
          d
            .update(source)
            .set({ status: "queued", errorReason: null })
            .where(and(inArray(source.id, reextract), eq(source.status, "failed"))),
        ]
      : []),
  ]);
  return startAgain(env, d, row);
}

/** Starts the queue of a Material that waited for the Learner and was just queued again. */
async function startAgain(env: Env, d: DrizzleD1Database, row: MaterialRow): Promise<RetryResult> {
  try {
    await startQueuedMaterials(env, row.profileId);
  } catch (error) {
    // The Material stays queued; the next upload or finish in this Profile wakes it.
    console.error("Could not resume processing", row.id, error);
  }
  const [current] = await d.select().from(material).where(eq(material.id, row.id));
  return { ok: true, material: await withSources(d, current!) };
}

/** «Повторить» for the Material: from the failed step, or all failed Sources when none was read. */
export async function retryMaterial(
  env: Env,
  userId: string,
  materialId: string,
): Promise<RetryResult> {
  const d = db(env);
  const row = await ownedMaterial(d, userId, materialId);
  if (!row) return { ok: false, error: "notFound" };
  if (await isReadOnly(d, row.profileId)) {
    return { ok: false, error: "conflict", message: NOTEBOOK_READ_ONLY };
  }
  // A second press while the Material waits to be started again changes nothing.
  if (row.status === "queued" && ((await waitingFlow(d, row)) || (await neverStarted(d, row)))) {
    return { ok: true, material: await withSources(d, row) };
  }
  if (row.status === "digestReady") return retryTextbook(env, d, row);
  return retry(env, d, row, undefined);
}

const NOT_WAITING = "Разобрать всё равно можно, только когда по языку ничего не нашли";

/**
 * «Всё равно разобрать»: all files are analysed, though the check found nothing about the language.
 * The skip marks go, the forced mark is set and the Material is queued, as after «Повторить»; the
 * queue wakes its waiting Workflow, or starts a new run when that one is gone.
 */
export async function analyzeAnyway(
  env: Env,
  userId: string,
  materialId: string,
): Promise<RetryResult> {
  const d = db(env);
  const row = await ownedMaterial(d, userId, materialId);
  if (!row) return { ok: false, error: "notFound" };
  if (await isReadOnly(d, row.profileId)) {
    return { ok: false, error: "conflict", message: NOTEBOOK_READ_ONLY };
  }
  // Every write takes only a Material that still waits, so a second press changes nothing.
  const waiting = and(eq(material.id, row.id), eq(material.status, "noLanguage"));
  const stillWaiting = d.select({ id: material.id }).from(material).where(waiting);
  const [, , queued] = await d.batch([
    d
      .update(source)
      .set({ relevance: null })
      .where(and(inArray(source.materialId, stillWaiting), eq(source.relevance, "skipped"))),
    // The press is progress: after a long wait it must not look quiet to restart recovery.
    d
      .update(materialFlow)
      .set({ updatedAt: new Date() })
      .where(inArray(materialFlow.materialId, stillWaiting)),
    d
      .update(material)
      .set({ status: "queued", forced: true, textbookStatus: "pending" })
      .where(waiting)
      .returning({ id: material.id }),
  ]);
  if (queued.length !== 1) return { ok: false, error: "conflict", message: NOT_WAITING };
  return startAgain(env, d, row);
}

/**
 * The states a «Повторить» goes on from when the Textbook edit did not go in. A restart may leave
 * the Material in the word step before the edit, or in «wordsFailed» with the edit lost too.
 */
const EDIT_STOPPED = new Set([
  "textbookFailed",
  "words",
  "wordsRetrying",
  "wordsFailed",
  "copyingFailed",
]);

/**
 * «Повторить» of a Textbook edit that did not go in, or of the words the word step did not take:
 * only that runs again, from the saved Digest, and the Material takes the last place in the
 * Profile's Textbook queue. The waiting Workflow is woken and checks the status set here.
 */
async function retryTextbook(
  env: Env,
  d: DrizzleD1Database,
  row: MaterialRow,
): Promise<RetryResult> {
  // A second press while the edit waits for its turn changes nothing.
  if (row.textbookStatus === "pending") return { ok: true, material: await withSources(d, row) };
  const [flow] = await d.select().from(materialFlow).where(eq(materialFlow.materialId, row.id));
  const state =
    flow?.machineVersion === MATERIAL_PROCESSING_VERSION
      ? (JSON.parse(flow.snapshot) as PersistedFlow).value
      : "";
  const from = row.textbookStatus === "failed" ? "failed" : "done";
  const waiting =
    from === "failed"
      ? EDIT_STOPPED.has(state)
      : !!row.wordsError && row.textbookStatus === "done" && state === "wordsFailed";
  if (!waiting)
    return {
      ok: false,
      error: "conflict",
      message:
        row.textbookStatus === "failed" || row.wordsError
          ? "Для этого материала повторить нельзя: его обработали по старой схеме"
          : "Учебник уже дополнен",
    };
  const queuedAt = new Date();
  const [taken] = await d
    .update(material)
    .set({ textbookStatus: "pending", textbookQueuedAt: queuedAt, wordsError: null })
    .where(and(eq(material.id, row.id), eq(material.textbookStatus, from)))
    .returning({ id: material.id });
  // Another press got here first and woke the edit already.
  if (!taken) return currentMaterial(d, row.id);
  try {
    // A run that a restart killed starts again from the saved flow, which takes this press.
    if (await runIsAlive(env, row.id)) {
      await (
        await processingInstance(env, row.id)
      ).sendEvent({
        type: RETRY_EVENT_TYPE,
        payload: {},
      });
    } else {
      await startResumedRun(env, row.id);
    }
  } catch (error) {
    // Without the wake nothing would run: show the failure again, so it can be pressed again.
    // Only this press's own mark goes back: a running edit must keep its place.
    await d
      .update(material)
      .set({ textbookStatus: from, wordsError: row.wordsError })
      .where(
        and(
          eq(material.id, row.id),
          eq(material.textbookStatus, "pending"),
          eq(material.textbookQueuedAt, queuedAt),
        ),
      );
    console.error("Could not resume the Textbook edit", row.id, error);
    return { ok: false, error: "conflict", message: "Не получилось запустить, попробуйте ещё раз" };
  }
  return currentMaterial(d, row.id);
}

/** The Material as it is now; it may have been deleted meanwhile. */
export async function currentMaterial(
  d: DrizzleD1Database,
  id: string,
): Promise<{ ok: true; material: Material } | { ok: false; error: "notFound" }> {
  const [current] = await d.select().from(material).where(eq(material.id, id));
  return current
    ? { ok: true, material: await withSources(d, current) }
    : { ok: false, error: "notFound" };
}

/** «Повторить» for one failed Source of a Material in «Ошибка». */
export async function retrySource(
  env: Env,
  userId: string,
  sourceId: string,
): Promise<RetryResult> {
  const d = db(env);
  const [found] = await d
    .select({ material, source })
    .from(source)
    .innerJoin(material, eq(material.id, source.materialId))
    .innerJoin(profile, eq(profile.id, material.profileId))
    .where(and(eq(source.id, sourceId), eq(profile.userId, userId)));
  if (!found) return { ok: false, error: "notFound" };
  if (await isReadOnly(d, found.material.profileId)) {
    return { ok: false, error: "conflict", message: NOTEBOOK_READ_ONLY };
  }
  if (found.source.status !== "failed") {
    return { ok: false, error: "conflict", message: "Этот файл не в ошибке" };
  }
  if (found.source.originalDeletedAt) {
    return { ok: false, error: "conflict", message: ORIGINAL_GONE };
  }
  return retry(env, d, found.material, [sourceId]);
}
