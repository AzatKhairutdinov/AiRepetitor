// The entry of a learner by the Tutor's link. A link works 7 days, for one use. It never opens a
// notebook outside the classes of its Tutor.
import { and, eq, isNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type {
  Invitation,
  InvitationLink,
  LearnerAccountRequest,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { user } from "../../db/auth-schema.ts";
import { classMember, classroom } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import {
  CLASS_NOT_FOUND,
  LEARNER_NOT_FOUND,
  LINK_DEAD,
  LINK_HAS_ACCOUNT,
  LINK_SIGNS_NOBODY_IN,
  LINK_OTHER_ACCOUNT,
  LINK_OWN_CLASS,
  LOGIN_TAKEN,
} from "../../shared/reasons.ts";
import { createLearnerAccount, setLoginPassword, shownName } from "../auth/index.ts";
import { linkSetsPassword, openClassProfile } from "../profiles/index.ts";
import { ownClass } from "./access.ts";
import { giveEarlierLessons } from "./lessons.ts";
import { linkEnd, linkOf, readToken } from "./link.ts";
import { type TutorResult, done, refused } from "./result.ts";

/** The answer of an entry by a link: the value, or the status and reason of a refusal. */
type EntryResult<T> =
  | { ok: true; value: T }
  | { ok: false; status: 403 | 404 | 409; message: string };

const turnedAway = (status: 403 | 404 | 409, message: string) =>
  ({ ok: false, status, message }) as const;

/** «Новая ссылка для входа»: the earlier link of the learner stops working. */
export async function createLink(
  env: Env,
  tutorId: string,
  classId: string,
  learnerId: string,
): Promise<TutorResult<InvitationLink>> {
  if (!(await ownClass(env, tutorId, classId))) return refused(404, CLASS_NOT_FOUND);
  const expiresAt = linkEnd();
  const [member] = await drizzle(env.DB)
    .update(classMember)
    .set({ linkExpiresAt: expiresAt })
    .where(
      and(
        eq(classMember.id, learnerId),
        eq(classMember.classroomId, classId),
        isNull(classMember.removedAt),
      ),
    )
    .returning({ id: classMember.id });
  if (!member) return refused(404, LEARNER_NOT_FOUND);
  return done(await linkOf(env, member.id, expiresAt));
}

/** The link of a token while it works; null when it is used, too old or replaced. */
async function openLink(env: Env, token: string) {
  const signed = await readToken(env, token);
  if (!signed || signed.expiresAt.getTime() <= Date.now()) return null;
  const [row] = await drizzle(env.DB)
    .select({ member: classMember, room: classroom, tutor: user })
    .from(classMember)
    .innerJoin(classroom, eq(classroom.id, classMember.classroomId))
    .innerJoin(user, eq(user.id, classroom.tutorId))
    .where(
      and(
        eq(classMember.id, signed.memberId),
        eq(classMember.linkExpiresAt, signed.expiresAt),
        isNull(classMember.removedAt),
      ),
    );
  return row ? { ...row, expiresAt: signed.expiresAt } : null;
}

type Link = NonNullable<Awaited<ReturnType<typeof openLink>>>;

/** Uses the link up. False when another request took it first: one link lets one person in. */
async function takeLink(env: Env, { member, expiresAt }: Link): Promise<boolean> {
  const taken = await drizzle(env.DB)
    .update(classMember)
    .set({ linkExpiresAt: null })
    .where(
      and(
        eq(classMember.id, member.id),
        eq(classMember.linkExpiresAt, expiresAt),
        isNull(classMember.removedAt),
      ),
    )
    .returning({ id: classMember.id });
  return taken.length > 0;
}

/** A taken link that let nobody in works again, unless the Tutor made a new one meanwhile. */
async function giveLinkBack(env: Env, { member, expiresAt }: Link): Promise<void> {
  await drizzle(env.DB)
    .update(classMember)
    .set({ linkExpiresAt: expiresAt })
    .where(
      and(
        eq(classMember.id, member.id),
        isNull(classMember.linkExpiresAt),
        isNull(classMember.removedAt),
      ),
    );
}

/** The work of a taken link. When it fails, the person can try the same link again. */
const orGiveBack = <T>(env: Env, link: Link, work: Promise<T>) =>
  work.catch(async (error: unknown) => {
    await giveLinkBack(env, link);
    throw error;
  });

/** What the page of a link offers, before the person enters. */
export async function getInvitation(env: Env, token: string): Promise<Invitation> {
  const link = await openLink(env, token);
  if (!link) return { state: "dead" };
  const { member, room, tutor } = link;
  const state =
    member.userId === null
      ? "join"
      : (await linkSetsPassword(env, member.userId, room.tutorId))
        ? "reset"
        : "signIn";
  return { state, className: room.name, tutorName: shownName(tutor) };
}

/**
 * The account of a member gets the class notebook and the lessons already due to the member. A
 * repeat changes nothing, so each later entry by a link finishes one that stopped halfway.
 */
async function enterClass(
  env: Env,
  member: { id: string; classroomId: string },
  userId: string,
): Promise<string> {
  await drizzle(env.DB).update(classMember).set({ userId }).where(eq(classMember.id, member.id));
  const notebook = await openClassProfile(env, userId, member.classroomId);
  await giveEarlierLessons(env, member.id);
  return notebook!.id;
}

/** A new person enters with a login and a password. The cookies sign them in. */
export async function createAccountByLink(
  env: Env,
  token: string,
  request: LearnerAccountRequest,
): Promise<EntryResult<{ profileId: string; cookies: string[] }>> {
  const link = await openLink(env, token);
  if (!link) return turnedAway(404, LINK_DEAD);
  if (link.member.userId !== null) return turnedAway(403, LINK_HAS_ACCOUNT);
  // Taken before the account is made, so no second account comes from one link.
  if (!(await takeLink(env, link))) return turnedAway(404, LINK_DEAD);
  const account = await orGiveBack(
    env,
    link,
    createLearnerAccount(env, { ...request, name: link.member.name }),
  );
  if (!account) {
    await giveLinkBack(env, link);
    return turnedAway(409, LOGIN_TAKEN);
  }
  const profileId = await orGiveBack(env, link, enterClass(env, link.member, account.userId));
  return { ok: true, value: { profileId, cookies: account.cookies } };
}

/** A person with an account adds the class to it. */
export async function joinByLink(
  env: Env,
  token: string,
  userId: string,
): Promise<EntryResult<{ profileId: string }>> {
  const link = await openLink(env, token);
  if (!link) return turnedAway(404, LINK_DEAD);
  const { member, room } = link;
  if (userId === room.tutorId) return turnedAway(403, LINK_OWN_CLASS);
  if (member.userId !== null && member.userId !== userId) {
    return turnedAway(403, LINK_OTHER_ACCOUNT);
  }
  const [present] = await drizzle(env.DB)
    .select({ id: classMember.id })
    .from(classMember)
    .where(
      and(
        eq(classMember.classroomId, room.id),
        eq(classMember.userId, userId),
        isNull(classMember.removedAt),
      ),
    );
  // In the class already: their notebook, and no second membership under another name of the list.
  if (present) {
    const taken = present.id === member.id && (await takeLink(env, link));
    const entry = enterClass(env, { id: present.id, classroomId: room.id }, userId);
    return { ok: true, value: { profileId: await (taken ? orGiveBack(env, link, entry) : entry) } };
  }
  if (!(await takeLink(env, link))) return turnedAway(404, LINK_DEAD);
  const profileId = await orGiveBack(env, link, enterClass(env, member, userId));
  return { ok: true, value: { profileId } };
}

/** A learner who forgot their password sets a new one and is signed in by the cookies. */
export async function setPasswordByLink(
  env: Env,
  token: string,
  password: string,
): Promise<EntryResult<{ cookies: string[] }>> {
  const link = await openLink(env, token);
  if (!link) return turnedAway(404, LINK_DEAD);
  const { userId } = link.member;
  // Asked again here: the account may have got an e-mail or another notebook since the page opened.
  if (userId === null || !(await linkSetsPassword(env, userId, link.room.tutorId))) {
    return turnedAway(403, LINK_SIGNS_NOBODY_IN);
  }
  if (!(await takeLink(env, link))) return turnedAway(404, LINK_DEAD);
  const work = enterClass(env, link.member, userId).then(() =>
    setLoginPassword(env, userId, password),
  );
  const cookies = await orGiveBack(env, link, work);
  return { ok: true, value: { cookies } };
}
