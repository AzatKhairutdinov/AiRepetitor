// The current Methodologist, as the eval calls it: the messages come from the builders of the API, the
// model call is `chat` with the options of the real review, and the answer goes through `readReview`.
// The only differences are the case, which stands for a Material, and the Playbook, which the caller
// gives: an Edition read from the database (edition.ts), never the files built into this code.
import type { Env } from "../../apps/api/src/shared/env.ts";
import {
  type ChatMessage,
  type ChatOptions,
  type ModelConfig,
  chat,
  parseJson,
} from "../../apps/api/src/shared/models/chat.ts";
import {
  methodologistModel,
  textbookMethodologistModel,
} from "../../apps/api/src/shared/models/roles.ts";
import {
  DIGEST_KINDS,
  METHODOLOGIST_MAX_TOKENS,
  digestReviewMessages,
  digestText,
  violationTexts,
  proveReview,
  readReview,
} from "../../apps/api/src/scopes/digest/index.ts";
import type { Playbook } from "../../apps/api/src/scopes/playbook/index.ts";
import {
  EDIT_KINDS,
  buildView,
  checkEdit,
  editReviewMessages,
  editText,
  sectionTitles,
} from "../../apps/api/src/scopes/textbook/index.ts";
import type { MethodologistCase, TextbookTopicData } from "./case.ts";
import type { Call, CaseResult, Finding } from "./metrics.ts";
import { priceMicroUsd } from "./prices.ts";

/** Same options as `reviewDigest` and `reviewEdit`: an answer in JSON, with room to reason. */
const CHAT_OPTIONS = { json: true, maxTokens: METHODOLOGIST_MAX_TOKENS } as const;

/** What the model call is: the one of `chat`, or a stand-in of a test. */
export type CallModel = typeof chat;

/** The Textbook of a case as the rows `buildView` reads, so that its short ids (T1, E1…) are the real ones. */
export function textbookView(textbook: TextbookTopicData[]) {
  const topics: Parameters<typeof buildView>[0]["topics"] = [];
  const entries: Parameters<typeof buildView>[0]["entries"] = [];
  const angles: Parameters<typeof buildView>[0]["angles"] = [];
  const links: Parameters<typeof buildView>[0]["links"] = [];
  const sources: Parameters<typeof buildView>[0]["sources"] = [];
  const idOfTitle = new Map<string, string>();
  for (const [t, topic] of textbook.entries())
    for (const [e, entry] of topic.entries.entries())
      idOfTitle.set(entry.title, `entry-${t + 1}-${e + 1}`);
  for (const [t, topic] of textbook.entries()) {
    const topicId = `topic-${t + 1}`;
    topics.push({
      id: topicId,
      profileId: "profile",
      section: topic.section,
      title: topic.title,
      position: t,
    });
    for (const [e, entry] of topic.entries.entries()) {
      const entryId = idOfTitle.get(entry.title)!;
      entries.push({
        id: entryId,
        topicId,
        title: entry.title,
        rule: JSON.stringify(entry.rule),
        tableJson: entry.table ? JSON.stringify(entry.table) : null,
        examples: JSON.stringify(entry.examples),
        // The sheets of the cases are old ones.
        viewJson: null,
        exceptions: null,
        position: e,
      });
      for (const angle of entry.angles) angles.push({ entryId, createdAt: new Date(0), ...angle });
      for (const materialId of entry.sources) sources.push({ entryId, materialId });
      for (const title of entry.seeAlso) {
        const seeAlsoId = idOfTitle.get(title);
        if (!seeAlsoId) throw new Error(`${entry.title}: no Entry titled ${title}`);
        links.push({ entryId, seeAlsoId });
      }
    }
  }
  return buildView({ topics, entries, angles, links, sources });
}

/** The messages the real Methodologist gets for the case. */
export function caseMessages(c: MethodologistCase, playbook: Playbook): ChatMessage[] {
  if (c.type === "digest")
    return digestReviewMessages({
      playbook,
      language: c.language,
      draft: c.digest,
      violations: c.violations,
      sources: c.sources,
    });
  return editReviewMessages({
    materialId: c.materialId,
    playbook,
    language: c.language,
    digest: c.digest,
    previous: c.previousDigest,
    view: textbookView(c.textbook),
    titles: sectionTitles(playbook),
    edit: c.edit,
    violations: c.violations,
  });
}

/** A violation of the code check of an edit that says a new Topic or Entry repeats one that exists. */
const REPEAT_VIOLATION = /^(?:Тема|Пункт) «(.+?)» (?:уже есть|повторяет) /;

/** The error kind of a repeat, as the Methodologist of the Textbook names it. */
const REPEAT_KIND = "дубль";

/**
 * The repeats that the code check of the real pipeline finds in the case. The pipeline stops the edit
 * there, before the Methodologist runs, so the eval counts each one as a found «дубль»: its quote is
 * the title of the new Topic or Entry. A Digest case has no such check.
 */
export function codeRepeats(c: MethodologistCase, playbook: Playbook): Finding[] {
  if (c.type !== "textbookEdit") return [];
  const violations = violationTexts(
    checkEdit(textbookView(c.textbook), c.edit, playbook.checks, c.materialId),
  );
  return violations.flatMap((violation) => {
    const title = REPEAT_VIOLATION.exec(violation)?.[1];
    return title ? [{ kind: REPEAT_KIND, quote: title }] : [];
  });
}

/** The model of the real Methodologist for the case, with the default settings of the API. */
export function caseModel(c: MethodologistCase, apiKey: string): ModelConfig {
  const env = { DEEPINFRA_API_KEY: apiKey } as Env;
  return c.type === "digest" ? methodologistModel(env) : textbookMethodologistModel(env);
}

/** What a variant changes in the real Methodologist's call: the model, and the temperature of a vote. */
export interface ReviewSettings {
  model?: string;
  temperature?: number;
}

/** The model of the case, or the model that a variant puts in its place. */
export function variantModel(c: MethodologistCase, apiKey: string, model?: string): ModelConfig {
  return { ...caseModel(c, apiKey), ...(model ? { model } : {}) };
}

/** The options of the real review, and a temperature when a variant sets one. */
export const reviewOptions = (temperature?: number): ChatOptions =>
  temperature === undefined ? CHAT_OPTIONS : { ...CHAT_OPTIONS, temperature };

/** One call of a model: its text, and the tokens, the time and the price of the call. */
export async function timedCall(
  model: ModelConfig,
  messages: ChatMessage[],
  options: ChatOptions,
  callModel: CallModel = chat,
): Promise<{ text: string; call: Call }> {
  const started = performance.now();
  const answer = await callModel(model, messages, options);
  // The time is the call of the model, its retries included, as the Learner waits for it.
  const ms = performance.now() - started;
  return {
    text: answer.text,
    call: {
      inputTokens: answer.inputTokens,
      outputTokens: answer.outputTokens,
      ms,
      costMicroUsd: priceMicroUsd(model.model, answer.inputTokens, answer.outputTokens),
    },
  };
}

/**
 * What the quote check searches, as the real review gives it: a Digest case holds the Digest and the
 * Source texts, an edit case the edit text and the Digest (with the earlier one) it is checked against.
 */
export function proofSubject(c: MethodologistCase, playbook: Playbook) {
  if (c.type === "digest")
    return { text: digestText(c.digest), sources: c.sources.map((s) => s.text) };
  return {
    text: editText(textbookView(c.textbook), sectionTitles(playbook), c.edit),
    sources: [c.digest, ...(c.previousDigest ? [c.previousDigest] : [])].map(digestText),
  };
}

/** One review of one case: its findings, and the tokens, the time and the price of the call. */
export async function reviewCase(
  c: MethodologistCase,
  apiKey: string,
  playbook: Playbook,
  callModel: CallModel = chat,
  settings: ReviewSettings = {},
): Promise<CaseResult> {
  const { text, call } = await timedCall(
    variantModel(c, apiKey, settings.model),
    caseMessages(c, playbook),
    reviewOptions(settings.temperature),
    callModel,
  );
  const review = proveReview(
    readReview(parseJson(text), c.type === "digest" ? DIGEST_KINDS : EDIT_KINDS),
    proofSubject(c, playbook),
  );
  return {
    caseId: c.id,
    // The reference cases place a «пропуск» in the Source texts, so its source quote locates it.
    findings: review.errors.map(({ kind, quote, sourceQuote }) => ({
      kind,
      quote: kind === "пропуск" ? (sourceQuote ?? quote) : quote,
    })),
    dropped: review.dropped.map(({ kind, quote, sourceQuote, reason }) => ({
      kind,
      quote,
      ...(sourceQuote === undefined ? {} : { sourceQuote }),
      reason,
    })),
    // What the Methodologist wrote to the Tutor, in Russian: the eval checks it against the rules.
    fixes: review.errors.map((error) => error.fix),
    calls: [call],
  };
}
