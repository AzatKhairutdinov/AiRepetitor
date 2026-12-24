// Playbook editions (ADR 0005, ADR 0022): an edition is the files built into this API, with the
// text standards of the current revision in place of the standards files. A Processing stores its
// edition in D1 when it starts, and every call of that Processing reads the files of that edition.
import { desc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { PlaybookWeights } from "@airepetitor/flows";
import {
  type LearnedPack,
  type ReplyPack,
  STANDARDS_BLOCKS,
  STANDARDS_CONFIG_PATH,
  type StandardsAgent,
  type StandardsAssignment,
  type StandardsBlock as BlockId,
  type StandardsPrompt,
  blockPath,
  canonicalStandardsConfig,
  estimateTokens,
  learnedPackPath,
  parseStandardsConfig,
  replyPackPath,
  standardsFor as buildStandards,
} from "@airepetitor/formats";
import { material, playbookEdition, playbookStandards } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import {
  STANDARDS_STALE,
  STANDARDS_TEXT_MAX,
  STOP_WORDS_MAX,
  STOP_WORD_MAX_LENGTH,
  standardsReason,
} from "../../shared/reasons.ts";
import type {
  CodeChecks,
  SaveStandardsRequest,
  Standards,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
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

/** The names the Team knows the blocks by. */
const BLOCK_NAMES: Record<BlockId, string> = {
  base: "База",
  revise: "Правка чужого текста",
  strict: "Строгий регистр",
};

const AGENTS: readonly StandardsAgent[] = ["tutor", "methodologist"];

/** The blocks each agent may get: the Tutor «База» and «Правка», the Methodologist «Строгий» and «База». */
const AGENT_BLOCKS: Record<StandardsAgent, readonly BlockId[]> = {
  tutor: ["base", "revise"],
  methodologist: ["strict", "base"],
};

/** The text standards of one revision, as stored. */
interface StandardsDraft {
  blocks: Record<BlockId, string>;
  replyPacks: (ReplyPack & { text: string })[];
  learnedPacks: (LearnedPack & { text: string })[];
  assignments: Record<StandardsAgent, StandardsAssignment>;
  stopWords: string[];
}

interface StandardsRevision extends StandardsDraft {
  revision: number;
}

/** What the files of the repository say; revision 1 is this. */
function seedStandards(): StandardsDraft {
  const config = parseStandardsConfig(PLAYBOOK_FILES[STANDARDS_CONFIG_PATH] ?? "");
  const text = (path: string) => PLAYBOOK_FILES[path] ?? "";
  return {
    blocks: {
      base: text(blockPath("base")),
      revise: text(blockPath("revise")),
      strict: text(blockPath("strict")),
    },
    replyPacks: config.replyPacks.map((p) => ({ ...p, text: text(replyPackPath(p.code)) })),
    learnedPacks: config.learnedPacks.map((p) => ({ ...p, text: text(learnedPackPath(p.code)) })),
    assignments: config.assignments,
    stopWords: config.stopWords,
  };
}

type StandardsRow = typeof playbookStandards.$inferSelect;

/** The columns of a revision that make its edition; the evaluation reads them from a copy of the D1 file. */
export type StoredStandards = Pick<
  StandardsRow,
  "revision" | "blocks" | "replyPacks" | "learnedPacks" | "assignments" | "stopWords"
>;

/** The columns of a stored edition. */
export type StoredEdition = Pick<
  typeof playbookEdition.$inferSelect,
  "edition" | "files" | "checks"
>;

const toRow = (s: StandardsRevision, createdBy: string | null) => ({
  revision: s.revision,
  blocks: JSON.stringify(s.blocks),
  replyPacks: JSON.stringify(s.replyPacks),
  learnedPacks: JSON.stringify(s.learnedPacks),
  assignments: JSON.stringify(s.assignments),
  stopWords: JSON.stringify(s.stopWords),
  createdBy,
});

const fromRow = (row: StoredStandards): StandardsRevision => ({
  revision: row.revision,
  blocks: JSON.parse(row.blocks),
  replyPacks: JSON.parse(row.replyPacks),
  learnedPacks: JSON.parse(row.learnedPacks),
  assignments: JSON.parse(row.assignments),
  stopWords: JSON.parse(row.stopWords),
});

/** The current revision: the largest. An empty table gets revision 1 from the repository files. */
async function currentStandards(env: Env): Promise<StandardsRevision> {
  const d = drizzle(env.DB);
  const latest = () =>
    d.select().from(playbookStandards).orderBy(desc(playbookStandards.revision)).limit(1);
  let [row] = await latest();
  if (!row) {
    await d
      .insert(playbookStandards)
      .values(toRow({ revision: 1, ...seedStandards() }, null))
      .onConflictDoNothing();
    [row] = await latest();
  }
  if (!row) throw new Error("The text standards could not be stored");
  return fromRow(row);
}

/** The files of the standards of one revision: `content/standards.json` and one text per block and pack. */
function standardsFiles(s: StandardsDraft): Record<string, string> {
  const files: Record<string, string> = {
    [STANDARDS_CONFIG_PATH]: canonicalStandardsConfig({
      assignments: s.assignments,
      stopWords: s.stopWords,
      replyPacks: s.replyPacks,
      learnedPacks: s.learnedPacks,
    }),
  };
  for (const block of STANDARDS_BLOCKS) files[blockPath(block)] = s.blocks[block];
  for (const pack of s.replyPacks) files[replyPackPath(pack.code)] = pack.text;
  for (const pack of s.learnedPacks) files[learnedPackPath(pack.code)] = pack.text;
  return files;
}

interface EditionFiles {
  edition: string;
  files: Record<string, string>;
  checks: CodeChecks;
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * The edition of a revision: the built-in files with the standards files replaced. The hash has
 * the order and the separators of `scripts/gen-playbook.ts`, so revision 1 gives the built-in hash.
 */
async function editionOf(s: StandardsDraft): Promise<EditionFiles> {
  const merged: Record<string, string> = { ...standardsFiles(s) };
  for (const [path, text] of Object.entries(PLAYBOOK_FILES))
    if (path !== STANDARDS_CONFIG_PATH && !path.startsWith("content/standards/"))
      merged[path] = text;
  const files: Record<string, string> = {};
  for (const path of Object.keys(merged).sort()) files[path] = merged[path]!;
  const edition = await sha256Hex(
    Object.entries(files)
      .map(([path, text]) => `${path}\0${text}\0`)
      .join(""),
  );
  return { edition, files, checks: { ...PLAYBOOK_CHECKS, stopWords: s.stopWords } };
}

/** The hash of the edition that Processing fixes now. */
export async function currentEdition(env: Env): Promise<string> {
  return (await editionOf(await currentStandards(env))).edition;
}

/** Stores the current edition (once) and fixes it on the Material, in one D1 call. */
export async function fixCurrentEdition(env: Env, materialId: string): Promise<string> {
  const { edition, files, checks } = await editionOf(await currentStandards(env));
  const d = drizzle(env.DB);
  await d.batch([
    d
      .insert(playbookEdition)
      .values({ edition, files: JSON.stringify(files), checks: JSON.stringify(checks) })
      .onConflictDoNothing(),
    d.update(material).set({ playbookEdition: edition }).where(eq(material.id, materialId)),
  ]);
  return edition;
}

/**
 * Pins the current edition on a Material that goes on after a restart, when the edition it has
 * lacks a file that the current one has (a Material saved before the file existed). Standards
 * files do not count: they change with every revision. Otherwise the pinned edition stays, so
 * the calls of the Processing keep using it. Returns whether the edition was changed.
 */
export async function repinMissingFiles(env: Env, materialId: string): Promise<boolean> {
  const [row] = await drizzle(env.DB)
    .select({ edition: material.playbookEdition })
    .from(material)
    .where(eq(material.id, materialId));
  const current = await editionOf(await currentStandards(env));
  if (row?.edition === current.edition) return false;
  // An edition that is not stored cannot be read at all: the current one replaces it.
  const pinned = row?.edition ? await loadPlaybook(env, row.edition).catch(() => null) : null;
  const lacks = Object.keys(current.files).some(
    (path) =>
      path !== STANDARDS_CONFIG_PATH &&
      !path.startsWith("content/standards/") &&
      !pinned?.has(path),
  );
  if (!lacks) return false;
  await fixCurrentEdition(env, materialId);
  return true;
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

/** The files and Code Checks of a stored edition, with the defaults of an edition older than they are. */
function readStoredEdition(row: StoredEdition): {
  files: Record<string, string>;
  checks: CodeChecks;
} {
  // Editions stored before Code Checks existed have none: check them by today's rules, but their
  // instructions ask for no rule views.
  const checks: CodeChecks = JSON.parse(row.checks) ?? {
    ...PLAYBOOK_CHECKS,
    maxCaptionWords: undefined,
  };
  // Editions stored before stop words existed have none: they catch nothing.
  return { files: JSON.parse(row.files), checks: { ...checks, stopWords: checks.stopWords ?? [] } };
}

/** The playbook of a stored edition, as `loadPlaybook` gives it. */
export function storedPlaybook(row: StoredEdition): Playbook {
  const { files, checks } = readStoredEdition(row);
  return makePlaybook(row.edition, files, checks);
}

/** The playbook of the edition that a revision of the standards makes, as `loadPlaybook` gives it. */
export async function revisionPlaybook(row: StoredStandards): Promise<Playbook> {
  const { edition, files, checks } = await editionOf(fromRow(row));
  return makePlaybook(edition, files, checks);
}

export async function loadPlaybook(env: Env, edition: string): Promise<Playbook> {
  let files: Readonly<Record<string, string>> | null = PLAYBOOK_FILES;
  let checks: CodeChecks | null = PLAYBOOK_CHECKS;
  if (edition !== PLAYBOOK_EDITION) {
    const [row] = await drizzle(env.DB)
      .select()
      .from(playbookEdition)
      .where(eq(playbookEdition.edition, edition));
    ({ files, checks } = row ? readStoredEdition(row) : { files: null, checks: null });
    if (!row) {
      // The current edition is stored only when a Processing fixes it; it can be read before.
      const current = await editionOf(await currentStandards(env));
      if (current.edition === edition) ({ files, checks } = current);
    }
  }
  if (!files || !checks) throw new Error(`Playbook edition ${edition} is not stored`);
  return makePlaybook(edition, files, checks);
}

/** The text rules of one prompt of one agent; the reply language is the one of the system. */
export const standardsFor = (
  p: Playbook,
  call: StandardsPrompt & { learnedLanguage: string },
): string => buildStandards(p, { ...call, replyLanguage: REPLY_LANGUAGE });

// --- The Team API of the text standards (ADR 0022) -----------------------------------------------

/** The standards of a revision, with the token estimates and who gets what. */
async function viewOf(s: StandardsRevision): Promise<Standards> {
  const { edition } = await editionOf(s);
  return {
    revision: s.revision,
    edition,
    blocks: STANDARDS_BLOCKS.map((id) => ({
      id,
      name: BLOCK_NAMES[id],
      text: s.blocks[id],
      tokens: estimateTokens(s.blocks[id]),
      agents: AGENTS.filter((a) => s.assignments[a].blocks.includes(id)),
    })),
    replyPacks: s.replyPacks.map((p) => ({
      ...p,
      tokens: estimateTokens(p.text),
      agents: AGENTS.filter((a) => s.assignments[a].replyPacks.includes(p.code)),
    })),
    learnedPacks: s.learnedPacks.map((p) => ({
      ...p,
      tokens: estimateTokens(p.text),
      agents: AGENTS.filter((a) => s.assignments[a].learnedPacks.includes(p.code)),
    })),
    stopWords: s.stopWords,
  };
}

/** The current standards, the revision and the edition they make. */
export async function getStandards(env: Env): Promise<Standards> {
  return viewOf(await currentStandards(env));
}

export type SaveStandardsResult =
  | { ok: true; standards: Standards }
  | { ok: false; reason: "invalid" | "conflict"; message: string };

const PACK_CODE = /^[a-z]{2,3}$/;

/** Lower-cased words with no empty ones and no repeats, in the order they came. */
const cleanStopWords = (words: readonly string[]) => [
  ...new Set(words.map((w) => w.trim().toLowerCase()).filter(Boolean)),
];

/** Checks a save and builds the standards it asks for, or says why it cannot. */
function draftOf(input: SaveStandardsRequest, current: StandardsRevision): StandardsDraft | string {
  const blocks = {} as Record<BlockId, string>;
  const enabled = {} as Record<BlockId, StandardsAgent[]>;
  for (const block of input.blocks) {
    if (block.id in blocks) return standardsReason.blocks;
    blocks[block.id] = block.text;
    enabled[block.id] = AGENTS.filter((a) => block.agents.includes(a));
    for (const agent of enabled[block.id])
      if (!AGENT_BLOCKS[agent].includes(block.id))
        return standardsReason.badAgent(BLOCK_NAMES[block.id], agent);
  }
  if (STANDARDS_BLOCKS.some((id) => !(id in blocks))) return standardsReason.blocks;

  const textProblem = (what: string, text: string, on: boolean) => {
    if (text.length > STANDARDS_TEXT_MAX) return standardsReason.longText(what);
    if (on && text.trim() === "") return standardsReason.emptyText(what);
    return null;
  };
  for (const id of STANDARDS_BLOCKS) {
    const problem = textProblem(BLOCK_NAMES[id], blocks[id], enabled[id].length > 0);
    if (problem) return problem;
  }

  const codes = (list: readonly { code: string }[]) => {
    const seen = new Set<string>();
    for (const { code } of list) {
      if (!PACK_CODE.test(code)) return standardsReason.packCode(code);
      if (seen.has(code)) return standardsReason.packCodeRepeats(code);
      seen.add(code);
    }
    return null;
  };
  const packProblem = (
    list: readonly { code: string; name: string; text: string; agents: StandardsAgent[] }[],
  ) => {
    const names = new Set<string>();
    for (const pack of list) {
      if (pack.name.trim() === "") return standardsReason.packName(pack.code);
      const name = pack.name.trim().toLowerCase();
      if (names.has(name)) return standardsReason.packNameRepeats(pack.name.trim());
      names.add(name);
      const problem = textProblem(pack.name.trim(), pack.text, pack.agents.length > 0);
      if (problem) return problem;
    }
    return null;
  };
  const problem =
    codes(input.replyPacks) ??
    codes(input.learnedPacks) ??
    packProblem(input.replyPacks) ??
    packProblem(input.learnedPacks);
  if (problem) return problem;
  for (const pack of input.replyPacks)
    if (pack.promptName.trim() === "") return standardsReason.packPromptName(pack.code);
  if (!input.replyPacks.some((p) => p.code === REPLY_LANGUAGE))
    return standardsReason.noReplyPack(REPLY_LANGUAGE);
  for (const [now, next] of [
    [current.replyPacks, input.replyPacks],
    [current.learnedPacks, input.learnedPacks],
  ] as const)
    for (const pack of now)
      if (!next.some((p) => p.code === pack.code)) return standardsReason.packDeleted(pack.code);

  const stopWords = cleanStopWords(input.stopWords);
  if (stopWords.length > STOP_WORDS_MAX) return standardsReason.tooManyStopWords;
  const tooLong = stopWords.find((w) => w.length > STOP_WORD_MAX_LENGTH);
  if (tooLong) return standardsReason.longStopWord(tooLong);

  const assignment = (agent: StandardsAgent): StandardsAssignment => ({
    blocks: STANDARDS_BLOCKS.filter((id) => enabled[id].includes(agent)),
    replyPacks: input.replyPacks.filter((p) => p.agents.includes(agent)).map((p) => p.code),
    learnedPacks: input.learnedPacks.filter((p) => p.agents.includes(agent)).map((p) => p.code),
  });
  return {
    blocks,
    replyPacks: input.replyPacks.map((p) => ({
      code: p.code,
      name: p.name.trim(),
      promptName: p.promptName.trim(),
      text: p.text,
    })),
    learnedPacks: input.learnedPacks.map((p) => ({
      code: p.code,
      name: p.name.trim(),
      text: p.text,
    })),
    assignments: { tutor: assignment("tutor"), methodologist: assignment("methodologist") },
    stopWords,
  };
}

/** One form for two standards that mean the same: the order of blocks and codes in a list of an agent does not count. */
function meaning(s: StandardsDraft): string {
  const order = <T extends string>(list: T[], all: readonly T[]) =>
    all.filter((x) => list.includes(x));
  const assignments = Object.fromEntries(
    AGENTS.map((agent) => [
      agent,
      {
        blocks: order(s.assignments[agent].blocks, STANDARDS_BLOCKS),
        replyPacks: order(
          s.assignments[agent].replyPacks,
          s.replyPacks.map((p) => p.code),
        ),
        learnedPacks: order(
          s.assignments[agent].learnedPacks,
          s.learnedPacks.map((p) => p.code),
        ),
      },
    ]),
  );
  return JSON.stringify({
    blocks: STANDARDS_BLOCKS.map((id) => s.blocks[id]),
    replyPacks: s.replyPacks.map((p) => [p.code, p.name, p.promptName, p.text]),
    learnedPacks: s.learnedPacks.map((p) => [p.code, p.name, p.text]),
    assignments,
    stopWords: s.stopWords,
  });
}

/**
 * Saves the standards as the next revision. A save made on an old revision, or one that loses the
 * race to another save, is a conflict. A save with no changes makes no revision and gives the
 * current one. Earlier revisions are never changed.
 */
export async function saveStandards(
  env: Env,
  input: SaveStandardsRequest,
  userId: string,
): Promise<SaveStandardsResult> {
  const current = await currentStandards(env);
  const draft = draftOf(input, current);
  if (typeof draft === "string") return { ok: false, reason: "invalid", message: draft };
  if (input.baseRevision !== current.revision)
    return { ok: false, reason: "conflict", message: STANDARDS_STALE };
  if (meaning(draft) === meaning(current)) return { ok: true, standards: await viewOf(current) };

  const next: StandardsRevision = { revision: current.revision + 1, ...draft };
  const stored = await drizzle(env.DB)
    .insert(playbookStandards)
    .values(toRow(next, userId))
    .onConflictDoNothing()
    .returning({ revision: playbookStandards.revision });
  if (stored.length === 0) return { ok: false, reason: "conflict", message: STANDARDS_STALE };
  return { ok: true, standards: await viewOf(next) };
}
