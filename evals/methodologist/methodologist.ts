// The current Methodologist, as the eval calls it: the messages come from the builders of the API, the
// model call is `chat` with the options of the real review, and the answer goes through `readReview`.
// The only differences are the Playbook (the one embedded in this build) and the case, which
// stands for a Material.
import type { Env } from "../../apps/api/src/shared/env.ts";
import {
  type ChatMessage,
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
  readReview,
} from "../../apps/api/src/scopes/digest/index.ts";
import { embeddedPlaybook } from "../../apps/api/src/scopes/playbook/index.ts";
import {
  EDIT_KINDS,
  buildView,
  editReviewMessages,
  sectionTitles,
} from "../../apps/api/src/scopes/textbook/index.ts";
import type { MethodologistCase, TextbookTopicData } from "./case.ts";
import type { CaseResult } from "./metrics.ts";
import { priceMicroUsd } from "./prices.ts";

/** Same options as `reviewDigest` and `reviewEdit`: an answer in JSON, with room to reason. */
const CHAT_OPTIONS = { json: true, maxTokens: METHODOLOGIST_MAX_TOKENS } as const;

/** What the model call is: the one of `chat`, or a stand-in of a test. */
type CallModel = typeof chat;

/** The Textbook of a case as the rows `buildView` reads, so that its short ids (T1, E1…) are the real ones. */
function textbookView(textbook: TextbookTopicData[]) {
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
export function caseMessages(c: MethodologistCase): ChatMessage[] {
  const playbook = embeddedPlaybook();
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

/** The model of the real Methodologist for the case, with the default settings of the API. */
export function caseModel(c: MethodologistCase, apiKey: string): ModelConfig {
  const env = { DEEPINFRA_API_KEY: apiKey } as Env;
  return c.type === "digest" ? methodologistModel(env) : textbookMethodologistModel(env);
}

/** One review of one case: its findings, and the tokens, the time and the price of the call. */
export async function reviewCase(
  c: MethodologistCase,
  apiKey: string,
  callModel: CallModel = chat,
): Promise<CaseResult> {
  const model = caseModel(c, apiKey);
  const messages = caseMessages(c);
  const started = performance.now();
  const answer = await callModel(model, messages, CHAT_OPTIONS);
  // The time is the call of the model, its retries included, as the Learner waits for it.
  const ms = performance.now() - started;
  const review = readReview(
    parseJson(answer.text),
    c.type === "digest" ? DIGEST_KINDS : EDIT_KINDS,
  );
  return {
    caseId: c.id,
    findings: review.errors.map(({ kind, quote }) => ({ kind, quote })),
    calls: [
      {
        inputTokens: answer.inputTokens,
        outputTokens: answer.outputTokens,
        ms,
        costMicroUsd: priceMicroUsd(model.model, answer.inputTokens, answer.outputTokens),
      },
    ],
  };
}
