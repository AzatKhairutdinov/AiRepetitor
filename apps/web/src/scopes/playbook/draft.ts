import { estimateTokens } from "@airepetitor/formats";
import type {
  Language,
  SaveStandardsRequest,
  Standards,
  StandardsAgent,
  StandardsBlockId,
} from "../../../../../libs/contract/src/client/api.schemas.ts";

/** The agents of the page, in the order it shows them. */
export const AGENTS: readonly { id: StandardsAgent; name: string }[] = [
  { id: "tutor", name: "Репетитор" },
  { id: "methodologist", name: "Методист" },
];

/** The blocks each agent can take, as the API allows them (ADR 0022). Other pairs are never shown. */
const AGENT_BLOCKS: Record<StandardsAgent, readonly StandardsBlockId[]> = {
  tutor: ["base", "revise"],
  methodologist: ["strict", "base"],
};

/**
 * The code of the reply-language pack that goes into a call; the same constant as `REPLY_LANGUAGE`
 * of the API (apps/api/src/scopes/playbook/playbook.ts), which web code cannot import.
 */
const REPLY_LANGUAGE = "ru";

const PACK_CODE = /^[a-z]{2,3}$/;

export interface DraftBlock {
  id: StandardsBlockId;
  name: string;
  text: string;
  agents: StandardsAgent[];
}

interface DraftReplyPack {
  code: string;
  name: string;
  promptName: string;
  text: string;
  agents: StandardsAgent[];
}

interface DraftLearnedPack {
  code: string;
  name: string;
  text: string;
  agents: StandardsAgent[];
}

/** What the Team has typed on the page; the stop words stay one text, a word on each line. */
export interface Draft {
  blocks: DraftBlock[];
  replyPacks: DraftReplyPack[];
  learnedPacks: DraftLearnedPack[];
  stopWords: string;
}

export function toDraft(standards: Standards): Draft {
  return {
    blocks: standards.blocks.map(({ id, name, text, agents }) => ({ id, name, text, agents })),
    replyPacks: standards.replyPacks.map(({ code, name, promptName, text, agents }) => ({
      code,
      name,
      promptName,
      text,
      agents,
    })),
    learnedPacks: standards.learnedPacks.map(({ code, name, text, agents }) => ({
      code,
      name,
      text,
      agents,
    })),
    stopWords: standards.stopWords.join("\n"),
  };
}

/** The body of a save: the draft on the revision the Team started from. */
export function toRequest(draft: Draft, baseRevision: number): SaveStandardsRequest {
  return {
    baseRevision,
    blocks: draft.blocks.map(({ id, text, agents }) => ({ id, text, agents })),
    replyPacks: draft.replyPacks.map(({ code, name, promptName, text, agents }) => ({
      code,
      name,
      promptName,
      text,
      agents,
    })),
    learnedPacks: draft.learnedPacks.map(({ code, name, text, agents }) => ({
      code,
      name,
      text,
      agents,
    })),
    stopWords: draft.stopWords.split("\n").filter((word) => word.trim() !== ""),
  };
}

/** The agents of a list with one added or taken out, in the order of `AGENTS`, so a switch back gives the same list. */
const withAgent = (agents: StandardsAgent[], agent: StandardsAgent, on: boolean) =>
  AGENTS.map((a) => a.id).filter((id) => (id === agent ? on : agents.includes(id)));

/** A block has one text for every agent that takes it, so an edit shows for all of them. */
export function setBlockText(draft: Draft, id: StandardsBlockId, text: string): Draft {
  return { ...draft, blocks: draft.blocks.map((b) => (b.id === id ? { ...b, text } : b)) };
}

/** Turns a block on or off for one agent. An agent that cannot take the block is left as it is. */
export function setBlockOn(
  draft: Draft,
  id: StandardsBlockId,
  agent: StandardsAgent,
  on: boolean,
): Draft {
  if (!AGENT_BLOCKS[agent].includes(id)) return draft;
  return {
    ...draft,
    blocks: draft.blocks.map((b) =>
      b.id === id ? { ...b, agents: withAgent(b.agents, agent, on) } : b,
    ),
  };
}

export function setReplyPackText(draft: Draft, code: string, text: string): Draft {
  return {
    ...draft,
    replyPacks: draft.replyPacks.map((p) => (p.code === code ? { ...p, text } : p)),
  };
}

export function setLearnedPackText(draft: Draft, code: string, text: string): Draft {
  return {
    ...draft,
    learnedPacks: draft.learnedPacks.map((p) => (p.code === code ? { ...p, text } : p)),
  };
}

export interface NewReplyPack {
  code: string;
  name: string;
  promptName: string;
}

/** Why a new reply pack cannot be added, in words for the Team; null when it can. */
export function replyPackProblem(draft: Draft, input: NewReplyPack): string | null {
  if (!PACK_CODE.test(input.code))
    return "Код — две или три строчные латинские буквы, например «sr».";
  if (draft.replyPacks.some((p) => p.code === input.code)) return "Пакет с таким кодом уже есть.";
  if (input.name.trim() === "") return "Укажите название, например «Сербский».";
  if (input.promptName.trim() === "") return "Укажите английское название, например «Serbian».";
  return null;
}

/** Adds a reply pack with no text and both agents on; the Team fills the text in. */
export function addReplyPack(draft: Draft, input: NewReplyPack): Draft {
  if (replyPackProblem(draft, input) !== null) return draft;
  const pack: DraftReplyPack = {
    code: input.code,
    name: input.name.trim(),
    promptName: input.promptName.trim(),
    text: "",
    agents: AGENTS.map((a) => a.id),
  };
  return { ...draft, replyPacks: [...draft.replyPacks, pack] };
}

/** The profile languages that have no learned-language pack yet. */
export function languagesWithoutPack(draft: Draft, languages: readonly Language[]): Language[] {
  const taken = new Set(draft.learnedPacks.map((p) => p.code));
  return languages.filter((l) => !taken.has(l.code));
}

/** Adds a learned-language pack for a profile language, with no text and both agents on. */
export function addLearnedPack(draft: Draft, language: Language): Draft {
  if (draft.learnedPacks.some((p) => p.code === language.code)) return draft;
  const pack: DraftLearnedPack = {
    code: language.code,
    name: language.name,
    text: "",
    agents: AGENTS.map((a) => a.id),
  };
  return { ...draft, learnedPacks: [...draft.learnedPacks, pack] };
}

/** The blocks of an agent that the page shows, in the order of `AGENT_BLOCKS`. */
export function blocksOf(draft: Draft, agent: StandardsAgent): DraftBlock[] {
  return AGENT_BLOCKS[agent].flatMap((id) => draft.blocks.filter((b) => b.id === id));
}

/** The reply pack that goes into a call, if the draft has it. */
function replyPackOf(draft: Draft): DraftReplyPack | undefined {
  return draft.replyPacks.find((p) => p.code === REPLY_LANGUAGE);
}

/** The tokens of one call of an agent: its blocks that are on, and the reply pack when it gets it. */
export function totalTokens(draft: Draft, agent: StandardsAgent): number {
  const blocks = blocksOf(draft, agent)
    .filter((b) => b.agents.includes(agent))
    .reduce((sum, b) => sum + estimateTokens(b.text), 0);
  const reply = replyPackOf(draft);
  return blocks + (reply?.agents.includes(agent) ? estimateTokens(reply.text) : 0);
}

/** What a Profile of the most costly learned language adds to a call of an agent. */
export function learnedTokens(draft: Draft, agent: StandardsAgent): number {
  return Math.max(
    0,
    ...draft.learnedPacks
      .filter((p) => p.agents.includes(agent))
      .map((p) => estimateTokens(p.text)),
  );
}
