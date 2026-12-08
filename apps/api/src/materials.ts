import { checkFile } from "@airepetitor/formats";
import {
  MATERIAL_PROCESSING_VERSION,
  RETRY_EVENT_TYPE,
  type MaterialProcessingContext,
  type PersistedFlow,
  advanceFlow,
  materialProcessing,
} from "@airepetitor/flows";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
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
  TextbookStatus,
} from "../../../libs/contract/src/server/api.schemas.ts";
import {
  material,
  materialDigest,
  materialFlow,
  message,
  profile,
  source,
  sourceText,
} from "./db/schema.ts";
import type { Env } from "./env.ts";
import { instanceId, startQueuedMaterials, takeTextbookTurn } from "./processing/queue.ts";
import type { Storage } from "./storage.ts";
import { forgetMaterialStatements } from "./textbook.ts";

/** A write link outlives a slow 1 GB upload. */
const WRITE_LINK_TTL_SECONDS = 6 * 60 * 60;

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
async function ownedMaterial(d: DrizzleD1Database, userId: string, materialId: string) {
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
export async function storedDigest(env: Env, materialId: string): Promise<Digest | null> {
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
  for (const s of sources) {
    const object = await env.FILES.head(s.originalKey);
    if (!object || object.size !== s.size) {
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

/** R2 deletes at most this many keys per call. */
const R2_DELETE_BATCH = 1000;

/**
 * A Material can be deleted once Processing ended. Not while uploading either: the browser may
 * still PUT files the delete could no longer find.
 */
const DELETABLE = new Set<MaterialStatus>(["digestReady", "failed"]);

export type DeleteResult = "ok" | "notFound" | "busy";

/**
 * Deletes a Material: D1 rows go first (Sources, Source texts, jobs, its Digest, Chat, Check
 * Reports, flow records and its part of the Textbook), then its files.
 */
export async function deleteMaterial(
  env: Env,
  userId: string,
  materialId: string,
): Promise<DeleteResult> {
  const d = db(env);
  const row = await ownedMaterial(d, userId, materialId);
  if (!row) return "notFound";
  if (!DELETABLE.has(row.status as MaterialStatus)) return "busy";

  const files = await d
    .select({
      original: source.originalKey,
      originalDeletedAt: source.originalDeletedAt,
      text: sourceText.textKey,
      audio: sourceText.audioKey,
    })
    .from(source)
    .leftJoin(sourceText, eq(sourceText.sourceId, source.id))
    .where(eq(source.materialId, materialId));
  const keys = files.flatMap((f) => [
    ...(f.originalDeletedAt ? [] : [f.original]),
    ...(f.text ? [f.text] : []),
    ...(f.audio ? [f.audio] : []),
  ]);

  // The Material leaves the Textbook in the same transaction: its Angles and source marks go by
  // cascade, then Entries and Topics nothing else holds. No model is called. A Textbook edit of
  // this Material still queued or running applies nothing after this: its rows would point at the
  // deleted Material, so D1 refuses its whole batch.
  // Only a delete that still sees a deletable status goes through. RETURNING, not meta.changes:
  // D1 counts the cascaded rows as changes too.
  const [deleted] = await d.batch([
    d
      .delete(material)
      .where(and(eq(material.id, materialId), inArray(material.status, [...DELETABLE])))
      .returning({ id: material.id }),
    ...forgetMaterialStatements(d, row.profileId),
  ]);
  if (deleted.length !== 1) return "busy";

  // A Material deleted during its Textbook edit would leave the Profile held by a Material that
  // no longer exists, so free it here; the next Material in the Textbook queue goes on.
  await d
    .update(profile)
    .set({ activeMaterialId: null })
    .where(and(eq(profile.id, row.profileId), eq(profile.activeMaterialId, materialId)));
  try {
    await takeTextbookTurn(env, row.profileId);
  } catch (error) {
    console.error("Could not start the next Textbook edit after a delete", row.profileId, error);
  }

  if (
    row.status === "failed" ||
    row.textbookStatus === "pending" ||
    row.textbookStatus === "failed"
  ) {
    // Its Workflow waits for «Повторить» or for its Textbook turn, which can no longer come.
    try {
      await (await env.PROCESSING.get(instanceId(materialId))).terminate();
    } catch (error) {
      console.warn("Could not stop the Workflow of a deleted Material", materialId, error);
    }
  }
  try {
    for (let i = 0; i < keys.length; i += R2_DELETE_BATCH)
      await env.FILES.delete(keys.slice(i, i + R2_DELETE_BATCH));
  } catch (error) {
    console.error("Could not delete the files of a deleted Material", materialId, error);
  }
  return "ok";
}
