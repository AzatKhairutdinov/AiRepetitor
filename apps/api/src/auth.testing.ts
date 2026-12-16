import type { PasswordHash } from "./shared/env.ts";

const PREFIX = "test-sha256$";

const sha256 = async (text: string) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");

/**
 * A fast password hash for tests only. The real hash is slow on purpose, and tests sign up many
 * Learners. Only a test imports this file; the app never does. The prefix shows a stored hash is
 * not a real one. A wrong password still fails the check.
 */
export const cheapPasswordHash: PasswordHash = {
  hash: async (password) => `${PREFIX}${await sha256(password)}`,
  verify: async ({ hash, password }) => hash === `${PREFIX}${await sha256(password)}`,
};

export const isCheapHash = (stored: string) => stored.startsWith(PREFIX);
