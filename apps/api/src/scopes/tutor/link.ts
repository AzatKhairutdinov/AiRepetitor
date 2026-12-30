// The link that lets one learner in. It holds the membership, its end and a signature, so the
// database keeps only the end: a new link sets a new end, and a use clears it.
import type { InvitationLink } from "../../../../../libs/contract/src/server/api.schemas.ts";
import type { Env } from "../../shared/env.ts";
import { hmac, sameText } from "../../shared/signing.ts";

const LINK_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;
/** A shorter link for a messenger; 22 base64url characters still hold 132 bits. */
const SIGNATURE_LENGTH = 22;

/** The end of a link that is made now. */
export const linkEnd = (now = Date.now()) => new Date(now + LINK_LIFETIME_MS);

async function signature(env: Env, memberId: string, ends: number) {
  const mac = await hmac(`invitation:${env.BETTER_AUTH_SECRET}`, `${memberId}\n${ends}`);
  return mac.slice(0, SIGNATURE_LENGTH);
}

/** The link of a membership whose link ends at `expiresAt`. */
export async function linkOf(env: Env, memberId: string, expiresAt: Date): Promise<InvitationLink> {
  const ends = expiresAt.getTime();
  const token = `${memberId}~${ends}~${await signature(env, memberId, ends)}`;
  return {
    url: new URL(`/join/${token}`, env.BETTER_AUTH_URL).href,
    expiresAt: expiresAt.toISOString(),
  };
}

/** What a token that this app signed holds; null for any other text. */
export async function readToken(env: Env, token: string) {
  const [memberId, ends, signed, ...rest] = token.split("~");
  if (!memberId || !ends || !signed || rest.length > 0) return null;
  if (!sameText(signed, await signature(env, memberId, Number(ends)))) return null;
  return { memberId, expiresAt: new Date(Number(ends)) };
}
