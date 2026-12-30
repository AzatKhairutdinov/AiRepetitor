// A given class lesson in the notebooks of its learners (ADR 0083): the copy of the lesson and of
// its «Конспект», then its rules and words (`copyLessonContent`). The first call makes a copy, and
// a later one takes a correction in place. No model is called.
import { and, eq, isNotNull, isNull, ne } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import {
  classMember,
  classroom,
  lessonGiven,
  material,
  materialDigest,
  profile,
  textbookEdit,
} from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { openClassProfile } from "../profiles/index.ts";
import type { ForgetHelp } from "./dictionary.ts";
import { copyLessonContent } from "./lessonCopy.ts";

/**
 * Puts a given class lesson in the class notebook of each current learner who has it: the ticked
 * ones, and each one when it was given to the whole class. `memberId` limits it to one learner.
 * Nothing changes for a lesson that is not given. A repeat changes nothing.
 */
export async function deliverLesson(
  env: Env,
  originId: string,
  forgetHelp: ForgetHelp,
  memberId?: string,
): Promise<void> {
  const d = drizzle(env.DB);
  const [origin] = await d
    .select({
      material,
      classroomId: classroom.id,
      tutorId: classroom.tutorId,
      digest: materialDigest.digest,
      playbookEdition: materialDigest.playbookEdition,
      edited: textbookEdit.materialId,
    })
    .from(material)
    .innerJoin(profile, eq(profile.id, material.profileId))
    .innerJoin(
      classroom,
      and(eq(classroom.id, profile.classroomId), eq(classroom.tutorId, profile.userId)),
    )
    .innerJoin(materialDigest, eq(materialDigest.materialId, material.id))
    .leftJoin(textbookEdit, eq(textbookEdit.materialId, material.id))
    .where(eq(material.id, originId));
  if (!origin?.material.givenAt) return;
  const { classroomId, tutorId, playbookEdition, edited } = origin;
  const { title, givenToAll, redoDigest, processedAt, createdAt } = origin.material;
  const members = await d
    .select({ userId: classMember.userId })
    .from(classMember)
    .leftJoin(
      lessonGiven,
      and(eq(lessonGiven.memberId, classMember.id), eq(lessonGiven.materialId, originId)),
    )
    .where(
      and(
        eq(classMember.classroomId, classroomId),
        isNotNull(classMember.userId),
        ne(classMember.userId, tutorId),
        isNull(classMember.removedAt),
        memberId ? eq(classMember.id, memberId) : undefined,
        givenToAll ? undefined : isNotNull(lessonGiven.memberId),
      ),
    );
  // A retelling of a redo takes the place of the old «Конспект» only at the end of its run.
  const digest = redoDigest ?? origin.digest;
  for (const { userId } of members) {
    const notebook = await openClassProfile(env, userId!, classroomId);
    if (!notebook) continue;
    const [copy] = await d
      .insert(material)
      .values({
        id: crypto.randomUUID(),
        profileId: notebook.id,
        originId,
        title,
        status: "digestReady",
        // A retelling has nothing for the «Учебник».
        textbookStatus: edited ? "done" : null,
        playbookEdition,
        processedAt: processedAt ?? new Date(),
        createdAt,
      })
      .onConflictDoUpdate({
        target: [material.originId, material.profileId],
        set: { title, textbookStatus: edited ? "done" : null },
      })
      .returning({ id: material.id });
    const row = { digest, playbookEdition };
    await d
      .insert(materialDigest)
      .values({ materialId: copy!.id, ...row })
      .onConflictDoUpdate({ target: materialDigest.materialId, set: row });
    await copyLessonContent(env, copy!.id, forgetHelp);
  }
}
