// «Журнал»: the homework and the days of practice of the learners of a class, and their mistakes.
// Only work in the notebooks of the class counts.
import type {
  ClassMistake,
  Journal,
  LearnerJournal,
  LearnerMistake,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import type { Env } from "../../shared/env.ts";
import { CLASS_NOT_FOUND, LEARNER_NOT_FOUND } from "../../shared/reasons.ts";
import { classMistakes, classPractice } from "../workouts/index.ts";
import { ownClass } from "./access.ts";
import { currentMembers, toLearner } from "./classes.ts";
import { lessonsOf } from "./lessons.ts";
import { linkOf } from "./link.ts";
import { type TutorResult, done, refused } from "./result.ts";

/** The given lessons that «Домашка» has a column for. */
const LESSONS_SHOWN = 3;
/** «Какие ошибки у класса». */
const MISTAKES_SHOWN = 3;
/** A learner «does not get» a rule or a word from this many mistakes on. */
const OFTEN = 2;

type Mistake = Awaited<ReturnType<typeof classMistakes>>[number];

/** The mistakes by the rule or the word they share; a mistake without one is left out. */
function groupBy(mistakes: readonly Mistake[], of: (m: Mistake) => string | undefined) {
  const groups = new Map<string, Mistake[]>();
  for (const mistake of mistakes) {
    const key = of(mistake);
    if (key === undefined) continue;
    groups.set(key, [...(groups.get(key) ?? []), mistake]);
  }
  return [...groups.values()];
}

/** The newest phrase of the mistakes of one rule, which come newest first. */
const phraseOf = (mistakes: readonly Mistake[]) => {
  const { rule, wrong, right } = mistakes[0]!;
  return { rule: rule!.name, wrong, right };
};

/** The mistakes of the class: first the one that more learners make, then the more frequent one. */
function commonMistakes(
  mistakes: readonly Mistake[],
  nameOf: (memberId: string) => string,
): ClassMistake[] {
  return groupBy(mistakes, (m) => m.rule?.id)
    .map((group) => ({ group, members: [...new Set(group.map((m) => m.memberId))] }))
    .sort((a, b) => b.members.length - a.members.length || b.group.length - a.group.length)
    .slice(0, MISTAKES_SHOWN)
    .map(({ group, members }) => ({ ...phraseOf(group), learners: members.map(nameOf) }));
}

export async function getJournal(
  env: Env,
  tutorId: string,
  classId: string,
): Promise<TutorResult<Journal>> {
  if (!(await ownClass(env, tutorId, classId))) return refused(404, CLASS_NOT_FOUND);
  const lessons = (await lessonsOf(env, tutorId, classId))
    .filter((lesson) => lesson.givenAt)
    .sort((a, b) => b.givenAt!.localeCompare(a.givenAt!))
    .slice(0, LESSONS_SHOWN);
  const members = await currentMembers(env, classId);
  const practice = await classPractice(
    env,
    classId,
    lessons.map((lesson) => lesson.id),
  );
  const names = new Map(members.map((m) => [m.id, m.name]));
  return done({
    lessons,
    learners: members.map((member) => {
      const { homework, days } = practice.find((p) => p.memberId === member.id)!;
      return { ...toLearner(member), homework, days };
    }),
    mistakes: commonMistakes(await classMistakes(env, classId), (id) => names.get(id)!),
  });
}

/** One learner of «Журнал»: the rules and the words with 2 or more mistakes, and no letter. */
export async function getLearner(
  env: Env,
  tutorId: string,
  classId: string,
  learnerId: string,
): Promise<TutorResult<LearnerJournal>> {
  if (!(await ownClass(env, tutorId, classId))) return refused(404, CLASS_NOT_FOUND);
  const member = (await currentMembers(env, classId)).find((m) => m.id === learnerId);
  if (!member) return refused(404, LEARNER_NOT_FOUND);
  const mistakes = (await classMistakes(env, classId)).filter((m) => m.memberId === learnerId);
  const often = (of: (m: Mistake) => string | undefined) =>
    groupBy(mistakes, of)
      .filter((group) => group.length >= OFTEN)
      .sort((a, b) => b.length - a.length);
  const rules: LearnerMistake[] = often((m) => m.rule?.id).map((group) => ({
    ...phraseOf(group),
    count: group.length,
  }));
  const words = often((m) => m.word?.id).map((group) => group[0]!.word!.text);
  const { linkExpiresAt } = member;
  const link =
    linkExpiresAt && linkExpiresAt.getTime() > Date.now()
      ? await linkOf(env, member.id, linkExpiresAt)
      : undefined;
  return done({ ...toLearner(member), ...(link && { link }), rules, words });
}
