import { checkFile } from "@airepetitor/formats";
import {
  MATERIAL_PROCESSING_VERSION,
  RETRY_EVENT_TYPE,
  type MaterialProcessingContext,
  type PersistedFlow,
  advanceFlow,
  materialProcessing,
} from "@airepetitor/flows";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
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
  SourceStatus,
  StartedUpload,
  TextbookStatus,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import {
  material,
  materialDigest,
  materialFlow,
  message,
  profile,
  source,
} from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { instanceId } from "../../shared/instanceId.ts";
import {
  type ObjectStore,
  objectStoreFor,
  s3Settings,
  type Storage,
} from "../../shared/storage.ts";
import { startQueuedMaterials } from "../orchestration/index.ts";

/** A write link outlives a slow 1 GB upload. */
const WRITE_LINK_TTL_SECONDS = 6 * 60 * 60;
/** Every part of an upload in parts but the last has this many bytes. */
const PART_SIZE = 8 * 1024 * 1024;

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
    .select({ id: profile.id })
    .from(profile)
    .where(and(eq(profile.id, profileId), eq(profile.userId, userId)));
  return Boolean(row);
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

async function withSources(d: DrizzleD1Database, row: MaterialRow): Promise<Material> {
  const sources = await d
    .select()
    .from(source)
    .where(eq(source.materialId, row.id))
    .orderBy(asc(source.position));
  return {
    ...toSummary(row),
    ...(row.errorReason ? { errorReason: row.errorReason } : {}),
    sources: sources.map(toSource),
  };
}

export async function listMaterials(env: Env, userId: string, profileId: string) {
  const d = db(env);
  if (!(await ownsProfile(d, userId, profileId))) return null;
  const rows = await d
    .select()
    .from(material)
    .where(eq(material.profileId, profileId))
    .orderBy(desc(material.createdAt));
  return rows.map(toSummary);
}

export async function getMaterial(env: Env, userId: string, materialId: string) {
  const d = db(env);
  const row = await ownedMaterial(d, userId, materialId);
  return row ? withSources(d, row) : null;
}

/** The Digest of an owned Material; null when the Material is not the user's or has none yet. */
export async function getDigest(
  env: Env,
  userId: string,
  materialId: string,
): Promise<Digest | null> {
  const d = db(env);
  if (!(await ownedMaterial(d, userId, materialId))) return null;
  return storedDigest(env, materialId);
}

/** The saved Digest of a Material, or null before Processing saved one. */
async function storedDigest(env: Env, materialId: string): Promise<Digest | null> {
  const [row] = await db(env)
    .select({ digest: materialDigest.digest })
    .from(materialDigest)
    .where(eq(materialDigest.materialId, materialId));
  return row ? (JSON.parse(row.digest) as Digest) : null;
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
  | { ok: false; error: "badRequest"; message: string };

export async function createMaterial(
  env: Env,
  storage: Storage,
  userId: string,
  profileId: string,
  request: CreateMaterialRequest,
): Promise<CreateResult> {
  const d = db(env);
  if (!(await ownsProfile(d, userId, profileId))) return { ok: false, error: "notFound" };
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
      originalKey: `originals/${materialId}/${id}`,
    });
  }

  const title = request.title?.trim() || null;
  await d.batch([
    d.insert(material).values({ id: materialId, profileId, title, status: "uploading" }),
    ...rows.map((row) => d.insert(source).values(row)),
  ]);

  const uploads = await Promise.all(
    rows.map(async (row) => ({
      sourceId: row.id,
      ...(await storage.writeLink(row.originalKey, row.mimeType, WRITE_LINK_TTL_SECONDS)),
    })),
  );
  const [created] = await d.select().from(material).where(eq(material.id, materialId));
  return { ok: true, created: { material: await withSources(d, created!), uploads } };
}

export type StartUploadResult =
  | { ok: true; started: StartedUpload }
  | { ok: false; error: "notFound" }
  | { ok: false; error: "badRequest"; message: string };

const partCount = (size: number) => Math.max(1, Math.ceil(size / PART_SIZE));

/**
 * Starts the upload in parts of one file, or resumes it, and gives links for the parts the S3
 * server does not have yet. Without S3 settings the file is one part and the local link takes it.
 */
export async function startUpload(
  env: Env,
  storage: Storage,
  userId: string,
  materialId: string,
  sourceId: string,
): Promise<StartUploadResult> {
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
    const link = await storage.writeLink(file.originalKey, file.mimeType, WRITE_LINK_TTL_SECONDS);
    return {
      ok: true,
      started: {
        sourceId,
        partSize: file.size,
        headers: link.headers,
        parts: [{ partNumber: 1, url: link.url }],
      },
    };
  }

  const store = objectStoreFor(env);
  const uploadId = file.uploadId ?? (await beginUpload(d, store, file));
  const have = new Set(
    (await store.listParts(file.originalKey, uploadId)).map((p) => p.partNumber),
  );
  const missing = Array.from({ length: partCount(file.size) }, (_, i) => i + 1).filter(
    (n) => !have.has(n),
  );
  const parts = await Promise.all(
    missing.map(async (partNumber) => ({
      partNumber,
      url: await storage.partLink(file.originalKey, uploadId, partNumber, WRITE_LINK_TTL_SECONDS),
    })),
  );
  return { ok: true, started: { sourceId, partSize: PART_SIZE, headers: {}, parts } };
}

/** Creates the upload at the S3 server and saves its id; when a second call saved one first, that one stays. */
async function beginUpload(d: DrizzleD1Database, store: ObjectStore, file: SourceRow) {
  const created = await store.createMultipart(file.originalKey, file.mimeType);
  const saved = await d
    .update(source)
    .set({ uploadId: created })
    .where(and(eq(source.id, file.id), isNull(source.uploadId)))
    .returning({ id: source.id });
  if (saved.length === 1) return created;
  await store.abortMultipart(file.originalKey, created);
  const [current] = await d
    .select({ uploadId: source.uploadId })
    .from(source)
    .where(eq(source.id, file.id));
  return current!.uploadId!;
}

/**
 * The size of the file in storage, or null when it is not there or its parts are not all there.
 * A file sent in parts is joined first; the parts are checked before, because joined parts cannot
 * be added to.
 */
async function storedSize(store: ObjectStore, file: SourceRow): Promise<number | null> {
  let object = await store.head(file.originalKey);
  if (file.uploadId && object?.size !== file.size) {
    const listed = await store.listParts(file.originalKey, file.uploadId);
    const whole =
      listed.length === partCount(file.size) &&
      listed.every((p, i) => p.partNumber === i + 1) &&
      listed.reduce((sum, p) => sum + p.size, 0) === file.size;
    if (!whole) return null;
    await store.completeMultipart(file.originalKey, file.uploadId, listed);
    object = await store.head(file.originalKey);
  }
  return object ? object.size : null;
}

export type ConfirmResult =
  | { ok: true; material: Material }
  | { ok: false; error: "notFound" }
  | { ok: false; error: "badRequest"; message: string };

/**
 * Marks the Material uploaded once every original is in storage with the declared size. A file sent
 * in parts is joined first.
 */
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
    if ((await storedSize(store, s)) !== s.size) {
      return {
        ok: false,
        error: "badRequest",
        message: `Файл ${s.fileName} не загрузился до конца`,
      };
    }
  }
  // Uploaded, then Processing starts; the Material takes its place in the Textbook queue now.
  await d.batch([
    d.update(source).set({ status: "uploaded" }).where(eq(source.materialId, materialId)),
    d
      .update(material)
      .set({ status: "queued", textbookStatus: "pending", textbookQueuedAt: new Date() })
      .where(eq(material.id, materialId)),
  ]);
  try {
    await startQueuedMaterials(env, row.profileId);
  } catch (error) {
    // The Material stays queued; the next upload or finish in this Profile starts it.
    console.error("Could not start processing", row.id, error);
  }
  const [current] = await d.select().from(material).where(eq(material.id, materialId));
  return { ok: true, material: await withSources(d, current!) };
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
async function waitingFlow(d: DrizzleD1Database, row: MaterialRow) {
  const [flow] = await d.select().from(materialFlow).where(eq(materialFlow.materialId, row.id));
  if (!flow || flow.machineVersion !== MATERIAL_PROCESSING_VERSION) return null;
  const snapshot = JSON.parse(flow.snapshot) as PersistedFlow<MaterialProcessingContext>;
  return snapshot.value === "failed" ? snapshot : null;
}

/**
 * Asks the machine what «Повторить» does and, if it goes on, marks the Sources it re-extracts,
 * queues the Material again and wakes its waiting Workflow. The Material takes its place in the
 * Textbook queue again. The Workflow sends the same RETRY again, with the Sources marked here.
 */
async function retry(
  env: Env,
  d: DrizzleD1Database,
  row: MaterialRow,
  sourceIds: string[] | undefined,
): Promise<RetryResult> {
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
  // A second press while the Material waits to be started again changes nothing.
  if (row.status === "queued" && (await waitingFlow(d, row))) {
    return { ok: true, material: await withSources(d, row) };
  }
  if (row.status === "digestReady") return retryTextbook(env, d, row);
  return retry(env, d, row, undefined);
}

/**
 * «Повторить» of a Textbook edit that did not go in: only the edit runs again, from the saved
 * Digest, and it takes the last place in the Profile's Textbook queue. The Workflow waiting in
 * «Учебник не дополнен» is woken and checks the status set here.
 */
async function retryTextbook(
  env: Env,
  d: DrizzleD1Database,
  row: MaterialRow,
): Promise<RetryResult> {
  // A second press while the edit waits for its turn changes nothing.
  if (row.textbookStatus === "pending") return { ok: true, material: await withSources(d, row) };
  const [flow] = await d.select().from(materialFlow).where(eq(materialFlow.materialId, row.id));
  const waiting =
    row.textbookStatus === "failed" &&
    flow?.machineVersion === MATERIAL_PROCESSING_VERSION &&
    (JSON.parse(flow.snapshot) as PersistedFlow).value === "textbookFailed";
  if (!waiting)
    return {
      ok: false,
      error: "conflict",
      message:
        row.textbookStatus === "failed"
          ? "Для этого материала повторить нельзя: его обработали по старой схеме"
          : "Учебник уже дополнен",
    };
  const queuedAt = new Date();
  const [taken] = await d
    .update(material)
    .set({ textbookStatus: "pending", textbookQueuedAt: queuedAt })
    .where(and(eq(material.id, row.id), eq(material.textbookStatus, "failed")))
    .returning({ id: material.id });
  // Another press got here first and woke the edit already.
  if (!taken) return currentMaterial(d, row.id);
  try {
    await (
      await env.PROCESSING.get(instanceId(row.id))
    ).sendEvent({
      type: RETRY_EVENT_TYPE,
      payload: {},
    });
  } catch (error) {
    // Without the wake nothing would run: show «Не получилось» again, so it can be pressed again.
    // Only this press's own mark goes back: a running edit must keep its place.
    await d
      .update(material)
      .set({ textbookStatus: "failed" })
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
async function currentMaterial(d: DrizzleD1Database, id: string): Promise<RetryResult> {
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
  if (found.source.status !== "failed") {
    return { ok: false, error: "conflict", message: "Этот файл не в ошибке" };
  }
  if (found.source.originalDeletedAt) {
    return { ok: false, error: "conflict", message: ORIGINAL_GONE };
  }
  return retry(env, d, found.material, [sourceId]);
}
