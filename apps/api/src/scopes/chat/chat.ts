// The Chat of a Material: the Tutor tells the Learner what Processing is doing. Messages come from
// flow transitions; the Tutor's model writes them by the Playbook, a Playbook fallback line stands
// in when it cannot. The Chat never fails the flow.
import {
  AUTO_RETRY_MINUTES,
  type FlowStep,
  type MaterialDigestContext,
  type MaterialProcessingContext,
  type SkippedFile,
} from "@airepetitor/flows";
import { asc, eq } from "drizzle-orm";
import { type DrizzleD1Database, drizzle } from "drizzle-orm/d1";
import type { Digest, LanguageCode } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { material, materialDigest, message, profile, source } from "../../db/schema.ts";
import type { Env } from "../../shared/env.ts";
import { languageName } from "../profiles/index.ts";
import { tutorModel } from "../../shared/models/roles.ts";
import { type Playbook, currentEdition, loadPlaybook, standardsFor } from "../playbook/index.ts";
import { ask, fill } from "../digest/index.ts";
import {
  FAILURE_REASON,
  PROCESSING_BROKE,
  WORDS_NOT_TAKEN,
  languageDative,
} from "../../shared/reasons.ts";

/** Something the Learner hears about, keyed by its section in `content/templates/chat.md`. */
export type ChatEvent =
  | { kind: "Материал принят" }
  | { kind: "Исходник прочитан" | "Исходник не прочитан"; sourceId: string }
  | { kind: "Конспект готов" }
  /** «Сделать заново» put the new lesson in the place of the old one. */
  | { kind: "Урок сделан заново" }
  /** No file has anything about the language: no Digest, and nothing goes on by itself. */
  | { kind: "Нет конспекта" }
  /** The saved Digest only retells the files: there is nothing about the language in them. */
  | { kind: "Только пересказ" }
  /** The saved Digest is an earlier version: it has fewer errors than the last one. */
  | { kind: "Взята лучшая версия" }
  /** Titles of the Entries the Textbook edit touched. */
  | { kind: "Учебник дополнен"; entries: string[] }
  /** The rules and words of which a trim of the Textbook edit let nothing in. */
  | { kind: "Пропущено из урока"; names: string[] }
  | { kind: "Ошибка материала"; reason: string }
  /** The first PROCESSING_BROKE in a row: the system tries again by itself. */
  | { kind: "Сбой, повторю сам" }
  /** PROCESSING_BROKE again: the Learner gets «Повторить». */
  | { kind: "Сбой, нужен Повторить" }
  /** The Textbook edit did not go in the first time: the system tries again by itself. */
  | { kind: "Учебник, повторю сам" }
  /** The Textbook edit did not go in again: the Learner gets «Повторить». */
  | { kind: "Учебник не дополнен" }
  /** The word step failed: only the words of the «Конспект» are in, the Learner gets «Повторить». */
  | { kind: "Слова не взяты"; reason: string }
  /** The worker read a recording by the backup speech path: the text may hold mistakes. */
  | { kind: "Речь прочитана запасным способом" }
  /** Processing broke outside the machine; «Повторить» cannot pick it up, so it is not offered. */
  | { kind: "Сбой обработки"; reason: string }
  /**
   * A file left out, and why: by the upload window, or by the check of the read files, which
   * gives the `sourceId`.
   */
  | { kind: "Пропущен файл"; fileName: string; reason: string; sourceId?: string };

type SourceFacts = { fileName: string; errorReason: string | null };

type Event = {
  type: string;
  sourceId?: string;
  ok?: boolean;
  touched?: string[];
  skipped?: string[];
  skippedFiles?: SkippedFile[];
  pickedRound?: number;
  lastRound?: number;
};

/** Longest wait for the Tutor's model; then the fallback line is written. */
const MODEL_WAIT_MS = 60_000;

/** Events whose Playbook line goes to the Learner as it is: the warning keeps its exact words. */
const FIXED_WORDING: readonly ChatEvent["kind"][] = [
  "Речь прочитана запасным способом",
  "Пропущен файл",
  "Взята лучшая версия",
  "Пропущено из урока",
  "Нет конспекта",
  "Только пересказ",
  "Слова не взяты",
  "Урок сделан заново",
];

/** Lines that the edition of an older Material does not have: the current edition says them. */
const NEWER_LINES: readonly ChatEvent["kind"][] = [
  "Пропущено из урока",
  "Нет конспекта",
  "Только пересказ",
  "Слова не взяты",
  "Урок сделан заново",
];

/** A redo posts no progress lines: of its flow the Learner hears only that it failed. */
const REDO_LINES: readonly ChatEvent["kind"][] = ["Ошибка материала", "Сбой, нужен Повторить"];

/**
 * The Chat events of one «Обработка материала» transition, in order. Pure. One transition may
 * carry two: the last Source failing also fails the Material.
 */
export function materialChatEvents(from: FlowStep | null, to: FlowStep, event: Event): ChatEvent[] {
  const events = progressEvents(from, to, event);
  if (!(to.snapshot.context as MaterialProcessingContext).redo) return events;
  return events.filter((e) => REDO_LINES.includes(e.kind));
}

function progressEvents(from: FlowStep | null, to: FlowStep, event: Event): ChatEvent[] {
  if (!from) return [{ kind: "Материал принят" }];
  const before = from.snapshot.context as MaterialProcessingContext;
  const after = to.snapshot.context as MaterialProcessingContext;
  const events: ChatEvent[] = [];
  if (event.type === "SOURCE_DONE" && event.sourceId && before.awaiting.includes(event.sourceId))
    events.push({
      kind: event.ok ? "Исходник прочитан" : "Исходник не прочитан",
      sourceId: event.sourceId,
    });
  // With no file that fits, no file is named: the line says it of the whole Material.
  if (event.type === "JUDGED" && to.snapshot.value === "digest")
    for (const file of event.skippedFiles ?? []) events.push({ kind: "Пропущен файл", ...file });
  if (to.snapshot.value === "noLanguage") events.push({ kind: "Нет конспекта" });
  if (to.snapshot.value === "retrying") events.push({ kind: "Сбой, повторю сам" });
  if (to.snapshot.value === "textbookRetrying") events.push({ kind: "Учебник, повторю сам" });
  if (to.snapshot.value === "textbookFailed") events.push({ kind: "Учебник не дополнен" });
  if (to.snapshot.value === "wordsFailed")
    events.push({ kind: "Слова не взяты", reason: WORDS_NOT_TAKEN });
  if (to.snapshot.value === "failed" && from.snapshot.value !== "failed")
    events.push(
      after.failure === "processingBroke"
        ? { kind: "Сбой, нужен Повторить" }
        : {
            kind: "Ошибка материала",
            reason: after.failure ? FAILURE_REASON[after.failure] : PROCESSING_BROKE,
          },
    );
  return events;
}

/**
 * The Chat events of one «Конспект» transition: the Digest is saved, and when the saved version is
 * not the last one, the Learner hears that it was picked on purpose. A retelling has its own line.
 * Pure.
 */
export function digestChatEvents(to: FlowStep, event: Event): ChatEvent[] {
  if (event.type !== "SAVED" || to.snapshot.value !== "saved") return [];
  if ((to.snapshot.context as MaterialDigestContext).retelling)
    return [{ kind: "Только пересказ" }];
  const earlier = event.pickedRound !== undefined && event.pickedRound !== event.lastRound;
  return earlier
    ? [{ kind: "Конспект готов" }, { kind: "Взята лучшая версия" }]
    : [{ kind: "Конспект готов" }];
}

/**
 * The Chat events of one «Правка Учебника» transition: the edit is applied. It names the Entries
 * the edit touched, then what was left out of it. Pure.
 */
export function textbookChatEvents(to: FlowStep, event: Event): ChatEvent[] {
  if (event.type !== "SAVED" || to.snapshot.value !== "saved") return [];
  const events: ChatEvent[] = [];
  if (event.touched?.length) events.push({ kind: "Учебник дополнен", entries: event.touched });
  if (event.skipped?.length) events.push({ kind: "Пропущено из урока", names: event.skipped });
  return events;
}

/** The Source rows the facts of an event come from; none for the other events. */
const factsQuery = (d: DrizzleD1Database, materialId: string, event: ChatEvent) => {
  const rows = d
    .select({ fileName: source.fileName, errorReason: source.errorReason })
    .from(source);
  switch (event.kind) {
    case "Материал принят":
      return rows.where(eq(source.materialId, materialId)).orderBy(asc(source.position));
    case "Исходник прочитан":
    case "Исходник не прочитан":
      return rows.where(eq(source.id, event.sourceId));
    default:
      return rows.where(eq(source.id, "")).limit(0);
  }
};

/** Facts for the fallback line and the model, as `{{name}}` values. */
function factsOf(
  event: ChatEvent,
  rows: SourceFacts[],
  language: string | undefined,
): Record<string, string> | null {
  switch (event.kind) {
    case "Нет конспекта":
    case "Только пересказ":
      return language ? { language: languageDative(languageName(language as LanguageCode)) } : null;
    case "Материал принят":
      return { files: rows.map((r) => `«${r.fileName}»`).join(", ") };
    case "Исходник прочитан":
    case "Исходник не прочитан": {
      const [row] = rows;
      return row ? { file: row.fileName, reason: row.errorReason ?? "причина неизвестна" } : null;
    }
    case "Сбой, повторю сам":
    case "Учебник, повторю сам":
      return { minutes: String(AUTO_RETRY_MINUTES) };
    case "Учебник не дополнен":
    case "Речь прочитана запасным способом":
    case "Конспект готов":
    case "Урок сделан заново":
    case "Взята лучшая версия":
    case "Сбой, нужен Повторить":
      return {};
    case "Учебник дополнен":
      return { entries: event.entries.map((t) => `«${t}»`).join(", ") };
    case "Пропущено из урока":
      return { names: event.names.map((t) => `«${t}»`).join(", ") };
    case "Ошибка материала":
    case "Сбой обработки":
    case "Слова не взяты":
      return { reason: event.reason };
    case "Пропущен файл":
      // The window shows the reason as a sentence; in the line it follows a colon.
      return {
        file: event.fileName,
        reason: event.reason.charAt(0).toLowerCase() + event.reason.slice(1),
      };
  }
}

/** Sections of `content/templates/chat.md` by heading. */
function fallbackLine(p: Playbook, kind: string, facts: Record<string, string>): string {
  const sections = p.file("content/templates/chat.md").split(/^## /m).slice(1);
  const body = sections
    .find((s) => s.startsWith(`${kind}\n`))
    ?.slice(kind.length + 1)
    .trim();
  return (body ?? kind).replace(/\{\{(\w+)\}\}/g, (whole, name: string) => facts[name] ?? whole);
}

/** «О чём материал» of the saved Digest, so the Tutor can say what it is about. */
function digestAbout(stored: string | undefined): string {
  return stored ? `О чём материал: ${(JSON.parse(stored) as Digest).about}` : "";
}

async function compose(
  env: Env,
  materialId: string,
  event: ChatEvent,
  facts: Record<string, string>,
  row: { edition: string | null; language: string } | undefined,
  storedDigest: string | undefined,
): Promise<string> {
  // A Material without its edition still gets a line, by the Playbook built into this API.
  const own = NEWER_LINES.includes(event.kind) ? null : row?.edition;
  const p = await loadPlaybook(env, own ?? (await currentEdition(env)));
  const fallback = fallbackLine(p, event.kind, facts);
  if (FIXED_WORDING.includes(event.kind)) return fallback;
  if (!row) return fallback;
  try {
    const system = [
      fill(p.file("content/tutor/chat.md"), languageName(row.language as LanguageCode)),
      standardsFor(p, {
        agent: "tutor",
        prompt: "chat.md",
        learnedLanguage: languageName(row.language as LanguageCode),
      }),
      `# Запретные слова\n\n${p.checks.forbiddenWords.join(", ")}`,
    ].join("\n\n");
    const user = [
      `Событие: ${event.kind}.`,
      `Заготовка: ${fallback}`,
      event.kind === "Конспект готов" ? digestAbout(storedDigest) : "",
    ]
      .filter(Boolean)
      .join("\n\n");
    // A hanging provider must not hold the step until Workflows time it out and fail the flow.
    const text = await Promise.race([
      ask(env, tutorModel(env), materialId, "chat", [
        { role: "system", content: system },
        { role: "user", content: user },
      ]),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("the model took too long")), MODEL_WAIT_MS),
      ),
    ]);
    return text.trim() || fallback;
  } catch (error) {
    console.warn("Chat falls back to the Playbook line", materialId, event.kind, error);
    return fallback;
  }
}

/**
 * Writes the Tutor's Messages for the events of one flow step. `stepId` is unique per step, so a
 * replayed step writes nothing new. A file the check skipped has its Source in the id instead, and
 * «нет конспекта» only its Material: the check can run again in a new run, whose step names start
 * over. A redo gives its `run`, so its Messages are new ones. Never throws: the Chat must not stop
 * Processing.
 */
export async function postMessages(
  env: Env,
  materialId: string,
  stepId: string,
  events: ChatEvent[],
  run?: string,
): Promise<void> {
  for (const [i, event] of events.entries()) {
    const key =
      event.kind === "Пропущен файл" && event.sourceId
        ? `skipped-source:${event.sourceId}`
        : event.kind === "Нет конспекта"
          ? "no-digest"
          : `${stepId}:${i}`;
    const scope = run ? `${materialId}:${run}` : materialId;
    await postMessage(env, materialId, `${scope}:${key}`, event);
  }
}

/** Work for a notify step, or null when the transition says nothing to the Learner. */
export function chatPoster(
  env: Env,
  materialId: string,
  events: ChatEvent[],
  run?: string,
): ((stepId: string) => Promise<void>) | null {
  return events.length ? (stepId) => postMessages(env, materialId, stepId, events, run) : null;
}

async function postMessage(
  env: Env,
  materialId: string,
  id: string,
  event: ChatEvent,
): Promise<void> {
  try {
    const d = drizzle(env.DB);
    // The Message, the Material with its Profile, the facts and the Digest are one D1 batch.
    const [[written], [row], sourceRows, [digest]] = await d.batch([
      d.select({ id: message.id }).from(message).where(eq(message.id, id)),
      d
        .select({ edition: material.playbookEdition, language: profile.language })
        .from(material)
        .innerJoin(profile, eq(profile.id, material.profileId))
        .where(eq(material.id, materialId)),
      factsQuery(d, materialId, event),
      d
        .select({ digest: materialDigest.digest })
        .from(materialDigest)
        .where(eq(materialDigest.materialId, materialId))
        .limit(event.kind === "Конспект готов" ? 1 : 0),
    ]);
    if (written) return;
    const facts = factsOf(event, sourceRows, row?.language);
    if (!facts) return;
    const text = await compose(env, materialId, event, facts, row, digest?.digest);
    await d.insert(message).values({ id, materialId, author: "tutor", text }).onConflictDoNothing();
  } catch (error) {
    console.error("Could not write a Chat Message", materialId, event.kind, error);
  }
}
