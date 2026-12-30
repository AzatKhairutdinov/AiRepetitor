// A lesson of a class is a Material in the class notebook of the Tutor. Its Processing ends with the
// Digest. «Выдать классу», and each later correction, take it on to the «Учебник» of the class and
// to the learners, in a new run of the same Processing.
import {
  type ClassLesson,
  MATERIAL_PROCESSING_VERSION,
  type MaterialProcessingContext,
  type PersistedFlow,
  materialProcessing,
  rebuildProcessing,
} from "@airepetitor/flows";
import { and, eq } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { drizzle } from "drizzle-orm/d1";
import { classroom, material, materialFlow, profile } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { reconcileSources } from "../extraction/index.ts";
import { saveMaterialFlow } from "../observability/index.ts";
import { endRun, startResumedRun } from "./runs.ts";

/** The class whose Tutor has the notebook of this Profile: joins a Material to it. */
export const tutorsClass = and(
  eq(classroom.id, profile.classroomId),
  eq(classroom.tutorId, profile.userId),
);

/** What a Material is to its class, from the columns of its row and of its class. */
export function classLessonFrom(row: {
  classroomId: string | null;
  originId: string | null;
  givenAt: Date | null;
}): ClassLesson | undefined {
  // A copy in the notebook of a learner is no lesson of its own.
  if (!row.classroomId || row.originId) return undefined;
  return row.givenAt ? "given" : "waiting";
}

/** Whether the Material is a lesson of a class, and whether it is given. */
export async function classLessonOf(env: Env, materialId: string) {
  const [row] = await drizzle(env.DB)
    .select({ classroomId: classroom.id, originId: material.originId, givenAt: material.givenAt })
    .from(material)
    .innerJoin(profile, eq(profile.id, material.profileId))
    .innerJoin(classroom, tutorsClass)
    .where(eq(material.id, materialId));
  return row && classLessonFrom(row);
}

/**
 * Takes a given class lesson on, from the saved Digest: its words and its «Правка Учебника» in the
 * class notebook of the Tutor, then the copies of the learners. A run that works for the lesson is
 * ended first. The Material waits for its turn of the Textbook queue from now on, and restart
 * recovery starts the run when this call cannot. `alongside` is the change of the lesson that the
 * run takes on: it is saved in the same write, so no change is left without a run.
 */
export async function startClassMerge(
  env: Env,
  materialId: string,
  alongside: BatchItem<"sqlite">[],
): Promise<void> {
  await endRun(env, materialId);
  const d = drizzle(env.DB);
  const [row] = await d
    .select({
      forced: material.forced,
      snapshot: materialFlow.snapshot,
      version: materialFlow.machineVersion,
    })
    .from(material)
    .innerJoin(materialFlow, eq(materialFlow.materialId, material.id))
    .where(eq(material.id, materialId));
  if (!row) throw new Error(`Material ${materialId} has no saved Processing`);
  // A flow of an older machine is not read (ADR 0004).
  const saved =
    row.version === MATERIAL_PROCESSING_VERSION
      ? (JSON.parse(row.snapshot) as PersistedFlow<MaterialProcessingContext>)
      : null;
  await saveMaterialFlow(env, {
    machine: materialProcessing,
    machineVersion: MATERIAL_PROCESSING_VERSION,
    materialId,
    from: saved,
    to: rebuildProcessing({
      ...(await reconcileSources(env, materialId)),
      digestShown: true,
      forced: row.forced,
      classLesson: "given",
      retelling: saved?.context.retelling ?? false,
    }),
    event: "GIVEN",
    // The flow and the Material change together, so recovery sees what is left to do.
    alongside: [
      ...alongside,
      d
        .update(material)
        .set({ textbookStatus: "pending", textbookQueuedAt: new Date(), wordsError: null })
        .where(eq(material.id, materialId)),
    ],
  });
  await startResumedRun(env, materialId);
}
