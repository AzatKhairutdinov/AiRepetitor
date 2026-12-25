// Text standards of the Tutor and the Methodologist: the blocks and the language packs that make
// the rules of a system prompt, and the stop words that code checks instead of the prompt (ADR 0005).
// The first set lives in content/standards/** and content/standards.json.

export type StandardsAgent = "tutor" | "methodologist";

/** «База», «Правка чужого текста», «Строгий регистр». */
export type StandardsBlock = "base" | "revise" | "strict";

/** What one agent gets: its blocks and the language packs, by code. */
export interface StandardsAssignment {
  blocks: StandardsBlock[];
  replyPacks: string[];
  learnedPacks: string[];
}

/** A pack of the reply language: `promptName` is the English name that «База» puts in. */
export interface ReplyPack {
  code: string;
  name: string;
  promptName: string;
}

/** A pack of a learned language, found by the Profile's language name. */
export interface LearnedPack {
  code: string;
  name: string;
}

/** content/standards.json: everything but the texts, which lie in `.md` files. */
export interface StandardsConfig {
  assignments: Record<StandardsAgent, StandardsAssignment>;
  stopWords: string[];
  replyPacks: ReplyPack[];
  learnedPacks: LearnedPack[];
}

export const STANDARDS_CONFIG_PATH = "content/standards.json";
/** The rules before text standards: an Edition without standards still gives these. */
export const OLD_RULES_PATH = "content/plain-russian.md";

export const STANDARDS_BLOCKS: readonly StandardsBlock[] = ["base", "revise", "strict"];
const AGENTS: readonly StandardsAgent[] = ["tutor", "methodologist"];

export const blockPath = (block: StandardsBlock) => `content/standards/${block}.md`;
export const replyPackPath = (code: string) => `content/standards/reply/${code}.md`;
export const learnedPackPath = (code: string) => `content/standards/learned/${code}.md`;

const fail = (what: string): never => {
  throw new Error(`${STANDARDS_CONFIG_PATH}: ${what}`);
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function strings(value: unknown, what: string): string[] {
  if (!Array.isArray(value) || value.some((v) => typeof v !== "string"))
    return fail(`${what} must be a list of strings`);
  return value as string[];
}

function records(value: unknown, what: string): Record<string, unknown>[] {
  if (!Array.isArray(value) || !value.every(isRecord)) return fail(`${what} must be a list`);
  return value as Record<string, unknown>[];
}

function text(item: Record<string, unknown>, key: string, what: string): string {
  const value = item[key];
  if (typeof value !== "string" || value.trim() === "") fail(`${what} needs a "${key}"`);
  return value as string;
}

function assignment(value: unknown, agent: string): StandardsAssignment {
  if (!isRecord(value)) return fail(`assignments.${agent} is missing`);
  const blocks = strings(value.blocks, `assignments.${agent}.blocks`);
  for (const block of blocks)
    if (!STANDARDS_BLOCKS.includes(block as StandardsBlock))
      fail(`assignments.${agent} names the unknown block "${block}"`);
  return {
    blocks: blocks as StandardsBlock[],
    replyPacks: strings(value.replyPacks, `assignments.${agent}.replyPacks`),
    learnedPacks: strings(value.learnedPacks, `assignments.${agent}.learnedPacks`),
  };
}

/** Reads content/standards.json; fails with a message that names the broken field. */
export function parseStandardsConfig(source: string): StandardsConfig {
  const raw: unknown = JSON.parse(source);
  if (!isRecord(raw)) return fail("must be an object");
  const assignments = isRecord(raw.assignments) ? raw.assignments : fail("assignments is missing");
  return {
    assignments: {
      tutor: assignment(assignments.tutor, "tutor"),
      methodologist: assignment(assignments.methodologist, "methodologist"),
    },
    stopWords: strings(raw.stopWords, "stopWords"),
    replyPacks: records(raw.replyPacks, "replyPacks").map((p) => ({
      code: text(p, "code", "a reply pack"),
      name: text(p, "name", "a reply pack"),
      promptName: text(p, "promptName", "a reply pack"),
    })),
    learnedPacks: records(raw.learnedPacks, "learnedPacks").map((p) => ({
      code: text(p, "code", "a learned pack"),
      name: text(p, "name", "a learned pack"),
    })),
  };
}

const PRINT_WIDTH = 100;

/**
 * JSON with a 2-space indent, as the repository's formatter writes it: a list of strings stays on
 * one line when it fits the print width, every other list and object takes a line per item.
 */
function render(value: unknown, indent: string, column: number): string {
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    if (value.every((v) => typeof v === "string")) {
      const inline = `[${value.map((v) => JSON.stringify(v)).join(", ")}]`;
      if (column + inline.length + 1 <= PRINT_WIDTH) return inline;
    }
    const inner = `${indent}  `;
    return `[\n${value.map((v) => inner + render(v, inner, inner.length)).join(",\n")}\n${indent}]`;
  }
  if (isRecord(value)) {
    const inner = `${indent}  `;
    const lines = Object.entries(value).map(([key, v]) => {
      const head = `${inner}${JSON.stringify(key)}: `;
      return head + render(v, inner, head.length);
    });
    return `{\n${lines.join(",\n")}\n${indent}}`;
  }
  return JSON.stringify(value);
}

/**
 * The one way to write content/standards.json: fixed key order, 2-space indent, final newline,
 * and the layout of the formatter, so `mise run fix` leaves the file as it is.
 */
export function canonicalStandardsConfig(config: StandardsConfig): string {
  const ordered = {
    assignments: Object.fromEntries(
      AGENTS.map((agent) => {
        const { blocks, replyPacks, learnedPacks } = config.assignments[agent];
        return [agent, { blocks, replyPacks, learnedPacks }];
      }),
    ),
    stopWords: config.stopWords,
    replyPacks: config.replyPacks.map(({ code, name, promptName }) => ({ code, name, promptName })),
    learnedPacks: config.learnedPacks.map(({ code, name }) => ({ code, name })),
  };
  return `${render(ordered, "", 0)}\n`;
}

/** The part of a Playbook that `standardsFor` reads. */
export interface StandardsSource {
  has(path: string): boolean;
  file(path: string): string;
}

/** One prompt of one agent; the file is `content/<agent>/<prompt>`. */
export type StandardsPrompt =
  | {
      agent: "tutor";
      prompt:
        | "chat.md"
        | "digest.md"
        | "textbook.md"
        | "revise.md"
        | "textbook-revise.md"
        | "digest-fix.md"
        | "textbook-fix.md"
        | "exercises.md";
    }
  | { agent: "methodologist"; prompt: "digest.md" | "textbook.md" | "exercises.md" };

export type StandardsCall = StandardsPrompt & {
  /** The Profile's language by its Russian name; a language without a pack adds nothing. */
  learnedLanguage: string;
  /** The code of the reply language; its pack names the language in «База». */
  replyLanguage: string;
};

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The prompts of a fix by Code Checks: they follow the messages of the writing call. */
const FIX_PROMPTS: ReadonlySet<string> = new Set(["digest-fix.md", "textbook-fix.md"]);

/**
 * The text rules of one prompt: «База» with the reply language, then «Правка чужого текста» or
 * «Строгий регистр», then the reply pack and the learned pack. An Edition saved before text
 * standards gives the old Russian rules. The stop words never enter the text. A fix prompt gets
 * only «Правка чужого текста»: the messages before it already hold the other rules.
 */
export function standardsFor(playbook: StandardsSource, call: StandardsCall): string {
  if (!playbook.has(STANDARDS_CONFIG_PATH)) return playbook.file(OLD_RULES_PATH);
  const config = parseStandardsConfig(playbook.file(STANDARDS_CONFIG_PATH));
  const assigned = config.assignments[call.agent];

  const reply = config.replyPacks.find((p) => p.code === call.replyLanguage);
  if (!reply) throw new Error(`${STANDARDS_CONFIG_PATH} has no reply pack "${call.replyLanguage}"`);

  const fix = call.agent === "tutor" && FIX_PROMPTS.has(call.prompt);
  const blocks: StandardsBlock[] = fix ? ["revise"] : ["base"];
  if (call.agent === "methodologist") blocks.push("strict");
  else if (call.prompt === "revise.md" || call.prompt === "textbook-revise.md")
    blocks.push("revise");

  const parts = blocks
    .filter((block) => assigned.blocks.includes(block))
    .map((block) =>
      playbook.file(blockPath(block)).replaceAll("{reply_language}", reply.promptName),
    );
  if (fix) return parts.map((p) => p.trim()).join("\n\n");
  if (assigned.replyPacks.includes(reply.code))
    parts.push(playbook.file(replyPackPath(reply.code)));
  const learned = config.learnedPacks.find((p) => sameName(p.name, call.learnedLanguage));
  if (learned && assigned.learnedPacks.includes(learned.code))
    parts.push(playbook.file(learnedPackPath(learned.code)));
  return parts.map((p) => p.trim()).join("\n\n");
}
