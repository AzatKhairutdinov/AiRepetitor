// The end of a Material's Processing, written by the run that reached it, or by restart recovery
// when a restart stopped that run first.
import type { MaterialProcessingContext, PersistedFlow } from "@airepetitor/flows";
import { asc, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { LanguageCode } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { material, profile, source } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { PROCESSING_BROKE, skippedFileReason } from "../../shared/reasons.ts";
import { noteRedoWarning, redoFactsOf } from "../../shared/redo.ts";
import { type ChatEvent, postMessages } from "../chat/index.ts";
import { swapDigestStatements } from "../digest/index.ts";
import { languageName } from "../profiles/index.ts";
import { finishTextbookEdit } from "./queue.ts";

/** Material status for each final state. */
const FINAL_STATUS: Record<string, "digestReady"> = { done: "digestReady" };

/** Writes the Material's final status and gives its Textbook turn on. A repeat changes nothing. */
export async function finishProcessing(
  env: Env,
  materialId: string,
  ended: PersistedFlow,
): Promise<void> {
  // Only the final states reach here; anything else would be a machine bug.
  const status = FINAL_STATUS[ended.value];
  const { textbook, redo, classLesson, retelling } = ended.context as MaterialProcessingContext;
  // A class lesson that is not given changes no Textbook, so its new Digest goes in here.
  if (redo) return finishRedo(env, materialId, classLesson === "waiting" && !retelling);
  await finishTextbookEdit(
    env,
    materialId,
    status
      ? {
          status,
          errorReason: null,
          textbookStatus: textbook,
          // Set when the Digest was first shown; a retelling is first shown here. The originals
          // are kept for their time from it (lifecycle/retention.ts).
          processedAt: sql`coalesce(${material.processedAt}, ${Date.now()})`,
        }
      : { status: "failed", errorReason: PROCESSING_BROKE, textbookStatus: null },
  );
}

/**
 * The end of a redo: the new lesson takes the place of the old one, and the Chat says so, with the
 * warnings of the new result. The edit of the Textbook put it in place already; a retelling has no
 * edit, so it goes in here. So does a class lesson that is not given yet (`held`), which has no edit
 * either. Name, date, place in the list and status stay. A repeat changes nothing.
 */
export async function finishRedo(env: Env, materialId: string, held = false): Promise<void> {
  const d = drizzle(env.DB);
  const [row] = await d
    .select({ material, language: profile.language })
    .from(material)
    .innerJoin(profile, eq(profile.id, material.profileId))
    .where(eq(material.id, materialId));
  if (!row) return;
  const { redoState, redoDigest, playbookEdition } = row.material;
  let facts = redoFactsOf(row.material);
  if (!redoState || !facts) return finishTextbookEdit(env, materialId);
  if (redoDigest !== null) {
    await d.batch([
      ...swapDigestStatements(d, materialId, redoDigest, playbookEdition!),
      ...(held ? [] : [noteRedoWarning(d, materialId, { retelling: true })]),
    ]);
    if (!held) facts = { ...facts, retelling: true };
  }
  const files = await d
    .select({
      id: source.id,
      fileName: source.fileName,
      status: source.status,
      relevance: source.relevance,
    })
    .from(source)
    .where(eq(source.materialId, materialId))
    .orderBy(asc(source.position));
  const reason = skippedFileReason(languageName(row.language as LanguageCode));
  const events: ChatEvent[] = [
    { kind: "Урок сделан заново" },
    ...files
      .filter((f) => f.status === "failed")
      .map((f) => ({ kind: "Исходник не прочитан" as const, sourceId: f.id })),
    ...files
      .filter((f) => f.relevance === "skipped")
      .map((f) => ({
        kind: "Пропущен файл" as const,
        sourceId: f.id,
        fileName: f.fileName,
        reason,
      })),
  ];
  if (facts.retelling) events.push({ kind: "Только пересказ" });
  if (facts.lesserVersion) events.push({ kind: "Взята лучшая версия" });
  if (facts.leftOut?.length) events.push({ kind: "Пропущено из урока", names: facts.leftOut });
  if (facts.speechFallback) events.push({ kind: "Речь прочитана запасным способом" });
  // The lines go first, so they are there when the card sees the end of the redo.
  await postMessages(env, materialId, "redo-done", events, facts.id);
  await finishTextbookEdit(env, materialId, {
    redoState: null,
    redoReason: null,
    redoFacts: null,
    // Still «pending» after «Повторить» of the copies for the learners of a class.
    textbookStatus: sql`replace(${material.textbookStatus}, 'pending', 'done')`,
  });
}
