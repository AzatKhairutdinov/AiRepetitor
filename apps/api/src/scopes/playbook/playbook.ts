// Playbook editions (ADR 0005): the embedded edition is stored in D1 when a Processing starts,
// and every call of that Processing reads the files of its own edition.
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { PlaybookWeights } from "@airepetitor/flows";
import { type StandardsPrompt, standardsFor as buildStandards } from "@airepetitor/formats";
import { material, playbookEdition } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import type { CodeChecks } from "../../../../../libs/contract/src/server/api.schemas.ts";
import {
  PLAYBOOK_CHECKS,
  PLAYBOOK_EDITION,
  PLAYBOOK_FILES,
  PLAYBOOK_WEIGHTS,
} from "../../playbook.generated.ts";

/** The code of the language the Tutor and the Methodologist write in; its pack names it in «База». */
export const REPLY_LANGUAGE = "ru";

export interface Playbook {
  edition: string;
  /** Whether this edition has the file; editions saved before a file existed do not. */
  has(path: string): boolean;
  file(path: string): string;
  checks: CodeChecks;
  /** Weights of the errors that score a version (content/weights.yaml). */
  weights: PlaybookWeights;
}

/** Stores the current edition (once) and fixes it on the Material, in one D1 call. */
export async function fixCurrentEdition(env: Env, materialId: string): Promise<string> {
  const d = drizzle(env.DB);
  await d.batch([
    d
      .insert(playbookEdition)
      .values({
        edition: PLAYBOOK_EDITION,
        files: JSON.stringify(PLAYBOOK_FILES),
        checks: JSON.stringify(PLAYBOOK_CHECKS),
      })
      .onConflictDoNothing(),
    d
      .update(material)
      .set({ playbookEdition: PLAYBOOK_EDITION })
      .where(eq(material.id, materialId)),
  ]);
  return PLAYBOOK_EDITION;
}

function makePlaybook(
  edition: string,
  files: Readonly<Record<string, string>>,
  checks: CodeChecks,
): Playbook {
  return {
    edition,
    checks,
    // Weights are not stored with an edition: an older edition is scored by today's weights.
    weights: PLAYBOOK_WEIGHTS,
    has: (path) => path in files,
    file(path) {
      const text = files[path];
      if (text === undefined) throw new Error(`Playbook ${edition} has no ${path}`);
      return text;
    },
  };
}

/** The edition embedded in this build, without D1: for code that runs outside a Processing. */
export const embeddedPlaybook = (): Playbook =>
  makePlaybook(PLAYBOOK_EDITION, PLAYBOOK_FILES, PLAYBOOK_CHECKS);

export async function loadPlaybook(env: Env, edition: string): Promise<Playbook> {
  let files: Readonly<Record<string, string>> | null = PLAYBOOK_FILES;
  let checks: CodeChecks | null = PLAYBOOK_CHECKS;
  if (edition !== PLAYBOOK_EDITION) {
    const [row] = await drizzle(env.DB)
      .select()
      .from(playbookEdition)
      .where(eq(playbookEdition.edition, edition));
    files = row ? JSON.parse(row.files) : null;
    // Editions stored before Code Checks existed have none: check them by today's rules.
    checks = row ? (JSON.parse(row.checks) ?? PLAYBOOK_CHECKS) : null;
    // Editions stored before stop words existed have none: they catch nothing.
    if (checks) checks = { ...checks, stopWords: checks.stopWords ?? [] };
  }
  if (!files || !checks) throw new Error(`Playbook edition ${edition} is not stored`);
  return makePlaybook(edition, files, checks);
}

/** The text rules of one prompt of one agent; the reply language is the one of the system. */
export const standardsFor = (
  p: Playbook,
  call: StandardsPrompt & { learnedLanguage: string },
): string => buildStandards(p, { ...call, replyLanguage: REPLY_LANGUAGE });
