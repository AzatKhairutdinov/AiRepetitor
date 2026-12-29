// The Textbook of a Profile: Sections (Playbook keys) → Topics → Entries → Angles. Reading it for
// the Learner, and everything a Textbook edit needs: the Entries a Digest touches, the request
// text, the Code Checks of an edit and applying it in one D1 batch. Shapes come from TypeSpec.
import type { LessonWord } from "@airepetitor/flows";
import { type SQLWrapper, and, asc, eq, inArray, isNull, notExists, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { type DrizzleD1Database, drizzle } from "drizzle-orm/d1";
import { z } from "zod";
import type {
  CodeChecks,
  Digest,
  DigestExample,
  DigestTable,
  LanguageCode,
  RuleView,
  Textbook,
  TextbookEdit,
  TextbookSectionKey,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import {
  ProfilesGetTextbookResponse,
  TeamGetTextbookEditResponse as TextbookEditSchema,
} from "../../../../../libs/contract/src/server/api.zod.ts";
import {
  material,
  materialDigest,
  profile,
  ruleCheck,
  textbookAngle,
  textbookEdit,
  textbookEntry,
  textbookEntrySource,
  textbookLink,
  textbookTopic,
} from "../../db/schema.ts";
import {
  cellText,
  digestText,
  ruleTable,
  sheetLines,
  exceptionLines,
  viewCaptions,
  viewForms,
  lessonsWithMistakes,
  readSheet,
  savedPairs,
  type StoredView,
} from "../digest/index.ts";
import type { Env } from "../../shared/env.ts";
import { allClosed, classLessonsClosed, closedLessonIds } from "./closedLessons.ts";
import {
  type ForgetHelp,
  type Violation,
  addWordStatements,
  chosenTopic,
  dictionaryStatements,
  forgetWordStatements,
  linkStatements,
  listedKeys,
  redoWordStatements,
} from "./dictionary.ts";
import { lessonChange } from "./lessonWords.ts";
import { openFixes } from "./ruleFix.ts";
import { sheetViolations, wholeSheets } from "./sheet.ts";
import { type Playbook, currentEdition, loadPlaybook } from "../playbook/index.ts";
import {
  type Structured,
  plainRussianViolations,
  structured,
  words,
} from "../../shared/structured.ts";

/** Section keys in Textbook order, as TypeSpec lists them. */
const SECTION_KEYS: readonly TextbookSectionKey[] =
  ProfilesGetTextbookResponse.shape.sections.element.shape.key.options;

const TEMPLATE = "content/templates/textbook.md";

/** Section names from the Playbook: lines «- `key` — Name» of the Template. */
export function sectionTitles(p: Playbook): Record<TextbookSectionKey, string> {
  const text = p.file(TEMPLATE);
  const titles = {} as Record<TextbookSectionKey, string>;
  for (const key of SECTION_KEYS) {
    const line = new RegExp(`^- \`${key}\` — (.+)$`, "m").exec(text);
    if (!line) throw new Error(`${TEMPLATE} names no Section ${key}`);
    titles[key] = line[1]!.trim();
  }
  return titles;
}

// --- The Textbook as stored ---------------------------------------------------------------------

interface ViewAngle {
  materialId: string;
  heading: string;
  text: string;
}

interface ViewEntry {
  /** Short id for the models: E1, E2, … in Textbook order. */
  key: string;
  id: string;
  topicId: string;
  title: string;
  rule: string[];
  /** None for an old sheet. */
  view?: RuleView;
  table?: DigestTable;
  examples: DigestExample[];
  exceptions?: string[];
  angles: ViewAngle[];
  /**
   * Set when the reader of the sheet took mistakes out of it (ADR 0046): the Angles whose text
   * changed. An edit of the Entry stores the cleaned texts.
   */
  cut?: { angles: Pick<ViewAngle, "materialId" | "text">[] };
  /** Materials the rule, its view, table, examples and exceptions came from. */
  sources: string[];
  /** Entry ids. */
  seeAlso: string[];
  position: number;
}

interface ViewTopic {
  /** Short id for the models: T1, T2, … in Textbook order. */
  key: string;
  id: string;
  section: TextbookSectionKey;
  title: string;
  position: number;
  entries: ViewEntry[];
}

/** The whole Textbook of a Profile, in order. Short ids are stable while nobody edits it. */
export interface TextbookView {
  topics: ViewTopic[];
  topicByKey: Map<string, ViewTopic>;
  entryByKey: Map<string, ViewEntry>;
  entryById: Map<string, ViewEntry>;
}

/** Rows of the Textbook of a Profile, as the statements of `viewStatements` read them. */
interface ViewRows {
  topics: (typeof textbookTopic.$inferSelect)[];
  entries: (typeof textbookEntry.$inferSelect)[];
  angles: (typeof textbookAngle.$inferSelect)[];
  links: (typeof textbookLink.$inferSelect)[];
  sources: (typeof textbookEntrySource.$inferSelect)[];
  /** The saved lessons that hold mistakes: a sheet drops the sentences that quote one. */
  lessons: { digest: string }[];
}

/**
 * The reads of the Textbook of a Profile (its id, or a subquery that selects it), for one D1
 * batch: topics, entries, Angles, links, Sources, lessons with mistakes. Each finds its rows
 * through subqueries, so none waits for another; `buildView` turns the results into the view.
 */
export function viewStatements(d: DrizzleD1Database, profileIds: readonly string[] | SQLWrapper) {
  const topicIds = d
    .select({ id: textbookTopic.id })
    .from(textbookTopic)
    .where(inArray(textbookTopic.profileId, profileIds));
  const entryIds = d
    .select({ id: textbookEntry.id })
    .from(textbookEntry)
    .where(inArray(textbookEntry.topicId, topicIds));
  return [
    d
      .select()
      .from(textbookTopic)
      .where(inArray(textbookTopic.profileId, profileIds))
      .orderBy(asc(textbookTopic.position)),
    d
      .select()
      .from(textbookEntry)
      .where(inArray(textbookEntry.topicId, topicIds))
      .orderBy(asc(textbookEntry.position)),
    d
      .select()
      .from(textbookAngle)
      .where(inArray(textbookAngle.entryId, entryIds))
      .orderBy(asc(textbookAngle.createdAt)),
    d.select().from(textbookLink).where(inArray(textbookLink.entryId, entryIds)),
    d.select().from(textbookEntrySource).where(inArray(textbookEntrySource.entryId, entryIds)),
    lessonsWithMistakes(d, profileIds),
  ] as const;
}

async function loadView(d: DrizzleD1Database, profileId: string): Promise<TextbookView> {
  const [topics, entries, angles, links, sources, lessons] = await d.batch(
    viewStatements(d, [profileId]),
  );
  return buildView({ topics, entries, angles, links, sources, lessons });
}

/** One rule of the Textbook, with what «Тренажёр» writes tasks from. */
export interface TextbookRule {
  /** The id of its Entry. */
  id: string;
  topicId: string;
  /** The title of its Topic. */
  topic: string;
  title: string;
  rule: string[];
  view?: RuleView;
  table?: DigestTable;
  examples: DigestExample[];
  exceptions?: string[];
}

/**
 * The rules of the Textbook of a Profile that «Тренажёр» and «Домашка» ask about, in Textbook order:
 * all but those that only closed lessons give (closedLessons.ts).
 */
export async function textbookRules(
  d: DrizzleD1Database,
  profileId: string,
): Promise<TextbookRule[]> {
  const view = await loadView(d, profileId);
  const closed = await closedLessonIds(d, profileId);
  return view.topics.flatMap((topic) =>
    topic.entries
      .filter((e) => !allClosed(closed, [...e.sources, ...e.angles.map((a) => a.materialId)]))
      .map(({ id, topicId, title, rule, view, table, examples, exceptions }) => ({
        id,
        topicId,
        topic: topic.title,
        title,
        rule,
        ...(view && { view }),
        ...(table && { table }),
        examples,
        ...(exceptions && { exceptions }),
      })),
  );
}

/** The view of the rows `viewStatements` read. */
export function buildView({
  topics: topicRows,
  entries: entryRows,
  angles: angleRows,
  links: linkRows,
  sources: sourceRows,
  lessons,
}: ViewRows): TextbookView {
  const pairs = savedPairs(lessons);
  const sectionOrder = (s: string) => SECTION_KEYS.indexOf(s as TextbookSectionKey);
  // A stored Topic of a Section that is gone (ADR 0023) is not part of the Textbook.
  const sorted = topicRows
    .filter((t) => sectionOrder(t.section) >= 0)
    .sort((a, b) => sectionOrder(a.section) - sectionOrder(b.section) || a.position - b.position);
  const view: TextbookView = {
    topics: [],
    topicByKey: new Map(),
    entryByKey: new Map(),
    entryById: new Map(),
  };
  let entryNo = 0;
  for (const [i, t] of sorted.entries()) {
    const topic: ViewTopic = {
      key: `T${i + 1}`,
      id: t.id,
      section: t.section as TextbookSectionKey,
      title: t.title,
      position: t.position,
      entries: [],
    };
    for (const e of entryRows.filter((row) => row.topicId === t.id)) {
      const sheet = readSheet(
        {
          rule: JSON.parse(e.rule) as string[],
          ...(e.viewJson ? { view: JSON.parse(e.viewJson) as StoredView } : {}),
          ...(e.tableJson ? { table: JSON.parse(e.tableJson) as DigestTable } : {}),
          examples: JSON.parse(e.examples) as DigestExample[],
          ...(e.exceptions ? { exceptions: JSON.parse(e.exceptions) as string[] } : {}),
          angles: angleRows
            .filter((a) => a.entryId === e.id)
            .map((a) => ({ materialId: a.materialId, heading: a.heading, text: a.text })),
        },
        pairs,
      );
      const entry: ViewEntry = {
        key: `E${++entryNo}`,
        id: e.id,
        topicId: t.id,
        title: e.title,
        ...sheet,
        sources: sourceRows.filter((r) => r.entryId === e.id).map((r) => r.materialId),
        seeAlso: linkRows.filter((l) => l.entryId === e.id).map((l) => l.seeAlsoId),
        position: e.position,
      };
      topic.entries.push(entry);
      view.entryByKey.set(entry.key, entry);
      view.entryById.set(entry.id, entry);
    }
    view.topics.push(topic);
    view.topicByKey.set(topic.key, topic);
  }
  return view;
}

/**
 * The Learner's Textbook: Sections with content, Topics with Entries. Which Materials the content
 * came from is not part of it. Null when the Profile is not this Learner's.
 */
export async function getTextbook(
  env: Env,
  userId: string,
  profileId: string,
): Promise<Textbook | null> {
  const d = drizzle(env.DB);
  const [owned] = await d
    .select({ id: profile.id })
    .from(profile)
    .where(and(eq(profile.id, profileId), eq(profile.userId, userId)));
  if (!owned) return null;
  const [topics, entries, angles, links, sources, lessons, fixes] = await d.batch([
    ...viewStatements(d, [profileId]),
    d
      .select({ id: ruleCheck.id, ruleRef: ruleCheck.ruleRef, afterJson: ruleCheck.afterJson })
      .from(ruleCheck)
      .where(
        and(
          eq(ruleCheck.profileId, profileId),
          eq(ruleCheck.status, "fixed"),
          isNull(ruleCheck.undoneAt),
        ),
      )
      .orderBy(asc(ruleCheck.createdAt)),
  ]);
  const view = buildView({ topics, entries, angles, links, sources, lessons });
  const open = openFixes(fixes, { entries, angles });
  const isClosed = await classLessonsClosed(env, profileId);
  const titles = sectionTitles(await loadPlaybook(env, await currentEdition(env)));
  return {
    sections: SECTION_KEYS.map((key) => ({
      key,
      title: titles[key],
      topics: view.topics
        .filter((t) => t.section === key && t.entries.length > 0)
        .map((t) => ({
          id: t.id,
          title: t.title,
          entries: t.entries.map((e) => ({
            id: e.id,
            title: e.title,
            rule: e.rule,
            ...(e.view ? { view: e.view } : {}),
            ...(e.table ? { table: e.table } : {}),
            examples: e.examples,
            ...(e.exceptions ? { exceptions: e.exceptions } : {}),
            seeAlso: e.seeAlso.flatMap((id) => {
              const target = view.entryById.get(id);
              return target ? [{ id, title: target.title }] : [];
            }),
            angles: e.angles.map((a) => ({ heading: a.heading, text: a.text })),
            ...(open.has(e.id) && { checkId: open.get(e.id) }),
            ...(isClosed([...e.sources, ...e.angles.map((a) => a.materialId)]) && { closed: true }),
          })),
        })),
    })).filter((s) => s.topics.length > 0),
  };
}

// --- An edit: input, checks, text for the Methodologist, applying it ----------------------------

/** The edit as the Tutor answers it. The words of the lesson are of the word step, not of it. */
export const editShape = structured<TextbookEdit>("textbook_edit", TextbookEditSchema);

/** At most this many Entries go to the Tutor in full by title match. */
const MAX_TOUCHED = 12;

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** Words that only join other words in a title: Russian, Spanish, English, German and French. */
const FUNCTION_WORDS = new Set(
  `в во на и а но с со о об по для от из к у за не или как что при до под над без
   de del el la los las un una y o en con para por a al lo se que
   the an of in on and or to for with at by
   der die das den dem eine und mit von zu im
   le les des du et ou au aux`.split(/\s+/),
);

/**
 * The stems of a title: function words dropped, words of up to four letters whole (so that «ar»,
 * «er» and «ir» stay apart), longer words cut to four letters so that forms of one word meet.
 */
const titleStems = (s: string) =>
  new Set(
    norm(s)
      .split(" ")
      .filter((w) => w && !FUNCTION_WORDS.has(w))
      .map((w) => w.slice(0, 4)),
  );

/** The share of the stems two titles have in common, from 0 to 1. */
function stemShare(a: string, b: string): number {
  const x = titleStems(a);
  const y = titleStems(b);
  const common = [...x].filter((w) => y.has(w)).length;
  const all = x.size + y.size - common;
  return all === 0 ? 0 : common / all;
}

/** A new Entry repeats another when this share of the stems of their titles is common. Start target. */
const ENTRY_REPEAT_SHARE = 0.75;

/** Two Topics of one Section repeat each other when their titles have the same set of stems. */
const repeatsTopic = (a: string, b: string) => norm(a) === norm(b) || stemShare(a, b) === 1;

/** Two Entries repeat each other when their titles have the same words or enough common stems. */
const repeatsEntry = (a: string, b: string) =>
  norm(a) === norm(b) || stemShare(a, b) >= ENTRY_REPEAT_SHARE;

/** Words long enough to tell a subject apart, cut to a stem so that forms of one word meet. */
const stems = (s: string) =>
  new Set(
    norm(s)
      .split(" ")
      .filter((w) => w.length >= 5)
      .map((w) => w.slice(0, 5)),
  );

/**
 * The Entries given in full for a Digest. First those it probably touches by title: the same title,
 * one inside the other, or a shared word stem with a block or map branch of the Digest, closer
 * matches first. Then the other Entries of their Topics, up to `MAX_TOUCHED` in all.
 */
function touchedEntries(view: TextbookView, digest: Digest): string[] {
  const titles = [...digest.blocks.map((b) => b.title), ...digest.map.map((m) => m.title)];
  const scored: { id: string; score: number }[] = [];
  for (const entry of view.entryById.values()) {
    const e = norm(entry.title);
    let score = 0;
    for (const title of titles) {
      const t = norm(title);
      if (!t || !e) continue;
      if (t === e) score = Math.max(score, 3);
      else if (t.includes(e) || e.includes(t)) score = Math.max(score, 2);
      else if ([...stems(title)].some((w) => stems(entry.title).has(w))) score = Math.max(score, 1);
    }
    if (score > 0) scored.push({ id: entry.id, score });
  }
  const matched = scored.sort((a, b) => b.score - a.score).map((s) => s.id);
  const neighbours = matched.flatMap((id) => {
    const topic = view.entryById.get(id)?.topicId;
    return view.topics.find((t) => t.id === topic)?.entries.map((e) => e.id) ?? [];
  });
  return [...new Set([...matched, ...neighbours])].slice(0, MAX_TOUCHED);
}

/** Entries this Material already put something into: a source of the rule or an Angle. */
function contributedEntries(view: TextbookView, materialId: string): string[] {
  return [...view.entryById.values()]
    .filter(
      (e) => e.sources.includes(materialId) || e.angles.some((a) => a.materialId === materialId),
    )
    .map((e) => e.id);
}

/**
 * The Entries the first request of an edit gives in full: those this Material already put
 * something into, then those its Digest touches.
 */
export const fullEntries = (view: TextbookView, digest: Digest, materialId: string): string[] => [
  ...new Set([...contributedEntries(view, materialId), ...touchedEntries(view, digest)]),
];

const quote = (s: string) => `«${s}»`;

/** The short ids of the Entries whose rule a lesson made again gave, so it writes them anew. */
export const rewrittenEntries = (
  view: TextbookView,
  materialId: string,
  redo: boolean,
): ReadonlySet<string> =>
  new Set(
    redo
      ? [...view.entryById.values()].filter((e) => e.sources.includes(materialId)).map((e) => e.key)
      : [],
  );

/**
 * The Entries of a lesson made again that the edit neither writes again nor drops. A rule is
 * written again by `updateEntries`; an Entry that has only the lesson's Angle also by a new Angle.
 */
export function leftOutEntries(
  view: TextbookView,
  edit: TextbookEdit,
  materialId: string,
): ViewEntry[] {
  const refs = (list: readonly { entry: string }[]) => list.map((x) => x.entry);
  const rewritten = new Set([...refs(edit.updateEntries), ...refs(edit.dropEntries ?? [])]);
  const angled = new Set(refs(edit.upsertAngles));
  return contributedEntries(view, materialId).flatMap((id) => {
    const e = view.entryById.get(id);
    if (!e || rewritten.has(e.key)) return [];
    return !e.sources.includes(materialId) && angled.has(e.key) ? [] : [e];
  });
}

/** The list in which an edit writes an Entry of a lesson made again. */
const rewriteList = (e: ViewEntry, materialId: string) =>
  e.sources.includes(materialId) ? "updateEntries" : "upsertAngles";

/** How an edit writes an Entry of a lesson made again. */
const writtenAgain = (e: ViewEntry, materialId: string) =>
  rewriteList(e, materialId) === "updateEntries"
    ? "весь Пункт заново в `updateEntries`"
    : "Ракурс этого урока заново в `upsertAngles`";

/**
 * The Entries a lesson made again gave before; empty for a lesson that gave none. «общий» marks one
 * that another lesson also gave: often by a source mark alone, which the Entry in full does not show.
 */
export function lessonBlock(view: TextbookView, materialId: string): string {
  const lines = contributedEntries(view, materialId).flatMap((id) => {
    const e = view.entryById.get(id);
    if (!e) return [];
    const from = [...e.sources, ...e.angles.map((a) => a.materialId)];
    const mark = from.some((m) => m !== materialId) ? " (общий)" : "";
    return `- ${e.key} ${quote(e.title)}${mark}: ${writtenAgain(e, materialId)} или \`dropEntries\`.`;
  });
  return lines.length
    ? `# Урок делают заново: его Пункты\n\nПравка пишет каждый из них заново или убирает.\n\n${lines.join("\n")}`
    : "";
}

/** An Entry in full; the Angle of `self` (the Material being edited in) is marked. */
function entryBlock(view: TextbookView, e: ViewEntry, self: string): string {
  const topic = view.topics.find((t) => t.id === e.topicId);
  const lines = [
    `### ${e.key} ${quote(e.title)} (Тема ${topic?.key} ${quote(topic?.title ?? "")})`,
  ];
  // The kind of the view; an Entry without this line is an old sheet.
  if (e.view) lines.push(`Вид: ${e.view.kind}`);
  lines.push(...e.rule, ...sheetLines(e));
  for (const x of e.examples) lines.push(`- ${x.target} — ${x.translation}`);
  lines.push(...exceptionLines(e.exceptions));
  if (e.angles.length) {
    lines.push("Ракурсы:");
    for (const a of e.angles)
      lines.push(
        `- ${quote(a.heading)}${a.materialId === self ? " (Ракурс этого материала)" : ""}: ${a.text}`,
      );
  }
  const seeAlso = e.seeAlso.flatMap((id) => view.entryById.get(id)?.key ?? []);
  if (seeAlso.length) lines.push(`См. также: ${seeAlso.join(", ")}`);
  return lines.join("\n");
}

/** The most characters of what the contents list shows of an Entry besides its title. */
const MAX_CONTENTS_FORM = 80;

/**
 * The main formula or forms of an Entry for the contents list: those of its view, else the first
 * column of its table, else the start of its rule.
 */
function mainForm({ view, table, rule }: ViewEntry): string {
  const forms = viewForms(view ?? {}).map((f) => f.form);
  const column = ruleTable({ view, table })?.rows.flatMap((row) => row.slice(0, 1).map(cellText));
  const text = forms.length
    ? forms.join("; ")
    : column?.length
      ? column.join(", ")
      : (rule[0] ?? view?.lines?.[0] ?? "");
  return text.length > MAX_CONTENTS_FORM
    ? `${text.slice(0, MAX_CONTENTS_FORM - 1).trimEnd()}…`
    : text;
}

/** The line of an Entry in the contents list. */
function contentsLine(e: ViewEntry): string {
  const form = mainForm(e);
  return `  - ${e.key} ${quote(e.title)}${form ? `: ${form}` : ""}`;
}

/** The contents of the Textbook: every Topic and one line for every Entry, by Section. */
function outline(view: TextbookView, titles: Record<TextbookSectionKey, string>): string {
  if (view.topics.length === 0) return "Учебник пока пуст.";
  return SECTION_KEYS.flatMap((key) => {
    const topics = view.topics.filter((t) => t.section === key);
    if (!topics.length) return [];
    return [
      `## ${titles[key]} (\`${key}\`)`,
      ...topics.flatMap((t) => [`- ${t.key} ${quote(t.title)}`, ...t.entries.map(contentsLine)]),
    ];
  }).join("\n");
}

/** The earlier Digest of a Material processed again; the Playbook instructions say what to do. */
const previousDigestBlock = (previous: Digest | null) =>
  previous ? `# Прежний Конспект этого материала\n\n${digestText(previous)}` : "";

/** What one edit is about: the Material, its Digest and, if it was edited in before, that Digest. */
export interface EditSubject {
  materialId: string;
  digest: Digest;
  /** The Digest of this Material that is in the Textbook now, when it is processed again. */
  previous: Digest | null;
  /** The lesson is made again: its Entries are written again or dropped. */
  redo?: boolean;
}

/**
 * What the Tutor reads for an edit: the Digest (and the earlier one when the Material is processed
 * again), the contents list, the Entries given in full and, for a redo, the Entries of the lesson.
 */
export function editRequest(
  view: TextbookView,
  titles: Record<TextbookSectionKey, string>,
  subject: EditSubject,
  fullEntries: readonly string[],
): string {
  const full = fullEntries.flatMap((id) => view.entryById.get(id) ?? []);
  return [
    `# Конспект нового материала\n\n${digestText(subject.digest)}`,
    previousDigestBlock(subject.previous),
    `# Учебник: Темы и Пункты\n\n${outline(view, titles)}`,
    `# Пункты целиком\n\n${full.length ? full.map((e) => entryBlock(view, e, subject.materialId)).join("\n\n") : "Нет."}`,
    subject.redo ? lessonBlock(view, subject.materialId) : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** The message that gives more Entries in full, after the request of `editRequest`. */
export function moreEntries(view: TextbookView, ids: readonly string[], self: string): string {
  const blocks = ids.flatMap((id) => view.entryById.get(id) ?? []);
  return `# Ещё Пункты целиком\n\n${blocks.map((e) => entryBlock(view, e, self)).join("\n\n")}`;
}

/** Existing Entries the edit changes (a part of the sheet or an Angle) that are not in `seen`. */
export function unseenEntries(
  view: TextbookView,
  edit: TextbookEdit,
  seen: readonly string[],
): string[] {
  const changed = [
    ...edit.updateEntries.map((u) => u.entry),
    ...edit.upsertAngles.map((a) => a.entry),
    ...edit.removeAngles.map((a) => a.entry),
  ];
  const ids = changed.flatMap((key) => view.entryByKey.get(key)?.id ?? []);
  return [...new Set(ids)].filter((id) => !seen.includes(id));
}

const entryWords = (e: {
  rule: string[];
  view?: RuleView;
  table?: DigestTable;
  examples: DigestExample[];
  exceptions?: string[];
}) =>
  [
    ...e.rule,
    // A `simple` table repeats the examples, so its words are not counted twice.
    ...(e.view && e.view.kind !== "simple" ? viewCaptions(e.view) : []),
    ...(e.table?.columns ?? []),
    ...(e.table?.rows.flat().flatMap((c) => c.segments.map((s) => s.text)) ?? []),
    ...e.examples.flatMap((x) => [x.target, x.translation]),
    ...(e.exceptions ?? []),
  ].reduce((sum, t) => sum + words(t).length, 0);

/** The lists of the operations of an edit. An operation is named by its list and place. */
export const EDIT_LISTS = [
  "createTopics",
  "createEntries",
  "updateEntries",
  "upsertAngles",
  "removeAngles",
  "dropEntries",
  "links",
] as const;

/** What the fix of a violation can write besides the operation that holds it. */
export interface FixNeed {
  lists: readonly (typeof EDIT_LISTS)[number][];
  /** The Entry that the violation names for these lists, by its short id. */
  entry?: string;
}

export interface EditViolation {
  /** In Russian, for the Tutor to fix. */
  message: string;
  /** The operation that holds it, as `updateEntries.0`; none for an Entry that none writes. */
  operation?: string;
  need?: FixNeed;
}

/** For a reference to an Entry that does not exist: a new one, maybe in a new Topic. */
const NEW_ENTRY: FixNeed = { lists: ["createTopics", "createEntries"] };

/**
 * Code Check violations of an edit, each with its operation; empty when it passes. `redo`: the lesson
 * is made again.
 */
export function checkEdit(
  view: TextbookView,
  edit: TextbookEdit,
  checks: CodeChecks,
  materialId: string,
  redo = false,
): EditViolation[] {
  const named = editViolations(view, edit, checks, materialId, new Set(), redo).map(
    ({ path, message, need }) => ({
      message,
      operation: path.split(".").slice(0, 2).join("."),
      ...(need && { need }),
    }),
  );
  const leftOut = (redo ? leftOutEntries(view, edit, materialId) : []).map((e) => ({
    message: `Пункт ${e.key} ${quote(e.title)} дал этот урок, а правка его пропускает. Дайте ${writtenAgain(e, materialId)} или уберите Пункт через \`dropEntries\`.`,
    need: {
      lists: [rewriteList(e, materialId), "createEntries", "dropEntries"] as const,
      entry: e.key,
    },
  }));
  const russian = EDIT_LISTS.flatMap((list) =>
    (edit[list] ?? []).flatMap((item, i) =>
      russianViolations({ [list]: [item] } as unknown as TextbookEdit, checks).map((message) => ({
        message,
        operation: `${list}.${i}`,
      })),
    ),
  );
  const all: EditViolation[] = [...named, ...leftOut, ...russian];
  return [...new Map(all.map((v) => [`${v.operation} ${v.message}`, v])).values()];
}

/**
 * The operations a fix writes again: those with a violation and those that point to a new Topic or
 * Пункт of one of them, since its fix may change the `ref`.
 */
export function faultedOperations(
  edit: TextbookEdit,
  violations: readonly EditViolation[],
): ReadonlySet<string> {
  const faulted = new Set<string>(violations.flatMap((v) => v.operation ?? []));
  const refsOf = (list: "createTopics" | "createEntries") =>
    new Set(edit[list].flatMap((x, i) => (faulted.has(`${list}.${i}`) ? [x.ref] : [])));
  const topics = refsOf("createTopics");
  for (const [i, e] of edit.createEntries.entries())
    if (topics.has(e.topic)) faulted.add(`createEntries.${i}`);
  const entries = refsOf("createEntries");
  for (const [i, a] of edit.upsertAngles.entries())
    if (entries.has(a.entry)) faulted.add(`upsertAngles.${i}`);
  for (const [i, l] of edit.links.entries())
    if (entries.has(l.entry) || entries.has(l.seeAlso)) faulted.add(`links.${i}`);
  return faulted;
}

/**
 * The new refs of the operations that a fix does not write, each with its title: a fix may not take
 * them, and the Tutor does not see those operations.
 */
export const keptRefs = (edit: TextbookEdit, faulted: ReadonlySet<string>): string[] =>
  (["createTopics", "createEntries"] as const).flatMap((list) =>
    edit[list].flatMap((x, i) =>
      faulted.has(`${list}.${i}`) ? [] : [`${x.ref} ${quote(x.title)}`],
    ),
  );

/** What the Tutor gets to fix: only the faulted operations, each in its list. */
export const faultedEdit = (
  edit: TextbookEdit,
  faulted: ReadonlySet<string>,
): Partial<TextbookEdit> =>
  Object.fromEntries(
    EDIT_LISTS.flatMap((list) => {
      const kept = (edit[list] ?? []).filter((_, i) => faulted.has(`${list}.${i}`));
      return kept.length ? [[list, kept]] : [];
    }),
  );

/**
 * The shape of a fix of an edit: only the lists that its violations can need. Where each operation
 * of a list is about an Entry of the Textbook that the violations name, no other Entry fits.
 */
export function editFixShape(
  view: TextbookView,
  edit: TextbookEdit,
  violations: readonly EditViolation[],
): Structured<Partial<TextbookEdit>> {
  const faulted = faultedOperations(edit, violations);
  const lists = EDIT_LISTS.flatMap((list) => {
    const operations = (edit[list] ?? []).filter((_, i) => faulted.has(`${list}.${i}`));
    const needs = violations.flatMap((v) => (v.need?.lists.includes(list) ? [v.need] : []));
    if (!operations.length && !needs.length) return [];
    const array =
      list === "dropEntries"
        ? TextbookEditSchema.shape[list].unwrap()
        : TextbookEditSchema.shape[list];
    const element: z.ZodObject = array.element;
    const named = [...operations, ...needs].map((x) => ("entry" in x ? x.entry : undefined));
    const known = named.filter((id): id is string => !!id && view.entryByKey.has(id));
    // A new ref or an unknown id stays free: the fix can point its operation at another Entry.
    const item =
      "entry" in element.shape && known.length === named.length
        ? element.extend({ entry: z.enum([...new Set(known)]) })
        : element;
    return [[list, z.array(item)] as const];
  });
  const shape: z.ZodType = z.strictObject(Object.fromEntries(lists));
  return structured("textbook_edit_fix", shape as z.ZodType<Partial<TextbookEdit>>);
}

type EditOperation = NonNullable<TextbookEdit[(typeof EDIT_LISTS)[number]]>[number];

/** What an operation of a fix shares with the faulted one whose place it takes. */
const operationKey = (op: EditOperation) => {
  if ("ref" in op) return op.ref;
  return "seeAlso" in op ? `${op.entry} ${op.seeAlso}` : op.entry;
};

/**
 * The edit with its faulted operations taken from the fix: the other operations never change. An
 * answer takes the place of the faulted operation with its key, or joins the end of its list; one
 * with the key of an operation that stays is not taken. A faulted operation with no answer goes.
 */
export function withFixedOperations(
  edit: TextbookEdit,
  fix: TextbookEdit,
  violations: readonly EditViolation[],
): TextbookEdit {
  const faulted = faultedOperations(edit, violations);
  const merged = <T extends EditOperation>(
    list: (typeof EDIT_LISTS)[number],
    before: readonly T[] = [],
    answer: readonly T[] = [],
  ): T[] => {
    const isFaulted = (i: number) => faulted.has(`${list}.${i}`);
    const stays = new Set(before.filter((_, i) => !isFaulted(i)).map(operationKey));
    const left = answer.filter((x) => !stays.has(operationKey(x)));
    const placed = before.flatMap((item, i) => {
      if (!isFaulted(i)) return [item];
      const at = left.findIndex((x) => operationKey(x) === operationKey(item));
      return at < 0 ? [] : left.splice(at, 1);
    });
    return [...placed, ...left];
  };
  const dropEntries = merged("dropEntries", edit.dropEntries, fix.dropEntries);
  return {
    createTopics: merged("createTopics", edit.createTopics, fix.createTopics),
    createEntries: merged("createEntries", edit.createEntries, fix.createEntries),
    updateEntries: merged("updateEntries", edit.updateEntries, fix.updateEntries),
    upsertAngles: merged("upsertAngles", edit.upsertAngles, fix.upsertAngles),
    removeAngles: merged("removeAngles", edit.removeAngles, fix.removeAngles),
    ...(dropEntries.length > 0 && { dropEntries }),
    links: merged("links", edit.links, fix.links),
  };
}

/**
 * The violations of `checkEdit` that name a piece of the edit: all but the plain-Russian ones and
 * the Entries left out. `noExampleNeeded` holds the refs of the sheets written in full that may
 * stay without an example.
 */
export function editViolations(
  view: TextbookView,
  edit: TextbookEdit,
  checks: CodeChecks,
  materialId: string,
  noExampleNeeded: ReadonlySet<string> = new Set(),
  redo = false,
): (Violation & { need?: FixNeed })[] {
  const v: (Violation & { need?: FixNeed })[] = [];
  const rewritten = rewrittenEntries(view, materialId, redo);
  const add = (path: string, message: string, more?: { sameAs?: string; need?: FixNeed }) =>
    v.push({ path, message, ...more });
  const newTopics = new Map(edit.createTopics.map((t) => [t.ref, t]));
  const newEntries = new Map(edit.createEntries.map((e) => [e.ref, e]));

  // (1) References: new refs are new, every reference leads somewhere.
  for (const { ref, path } of [
    ...edit.createTopics.map((t, i) => ({ ref: t.ref, path: `createTopics.${i}` })),
    ...edit.createEntries.map((e, i) => ({ ref: e.ref, path: `createEntries.${i}` })),
  ])
    if (view.topicByKey.has(ref) || view.entryByKey.has(ref))
      add(path, `Новый id ${ref} уже занят в Учебнике: дайте новый вида nt1 или ne1.`);
  for (const [i, t] of edit.createTopics.entries())
    if (edit.createTopics.findIndex((x) => x.ref === t.ref) < i)
      add(`createTopics.${i}`, "У новых Тем повторяется ref.");
  for (const [i, e] of edit.createEntries.entries())
    if (edit.createEntries.findIndex((x) => x.ref === e.ref) < i)
      add(`createEntries.${i}`, "У новых Пунктов повторяется ref.");
  const isEntry = (ref: string) => view.entryByKey.has(ref) || newEntries.has(ref);
  for (const [i, e] of edit.createEntries.entries())
    if (!view.topicByKey.has(e.topic) && !newTopics.has(e.topic))
      add(
        `createEntries.${i}`,
        `Пункт ${quote(e.title)} ссылается на Тему ${e.topic}, которой нет.`,
        { need: { lists: ["createTopics"] } },
      );
  for (const [i, u] of edit.updateEntries.entries())
    if (!view.entryByKey.has(u.entry))
      add(
        `updateEntries.${i}`,
        `Обновление ссылается на Пункт ${u.entry}, которого нет в Учебнике.`,
        { need: NEW_ENTRY },
      );
  for (const [i, a] of edit.upsertAngles.entries())
    if (!isEntry(a.entry))
      add(
        `upsertAngles.${i}`,
        `Ракурс ${quote(a.heading)} ссылается на Пункт ${a.entry}, которого нет.`,
        { need: NEW_ENTRY },
      );
  for (const [i, r] of edit.removeAngles.entries()) {
    const entry = view.entryByKey.get(r.entry);
    if (!entry?.angles.some((a) => a.materialId === materialId))
      add(`removeAngles.${i}`, `У Пункта ${r.entry} нет Ракурса этого материала: убирать нечего.`);
    if (edit.upsertAngles.some((a) => a.entry === r.entry))
      add(
        `removeAngles.${i}`,
        `Ракурс Пункта ${r.entry} и заменён, и убран: оставьте что-то одно.`,
      );
  }
  const own = new Set(redo ? contributedEntries(view, materialId) : []);
  for (const [i, r] of (edit.dropEntries ?? []).entries()) {
    const path = `dropEntries.${i}`;
    const id = view.entryByKey.get(r.entry)?.id;
    if (!redo) add(path, `Пункт ${r.entry} убирают, только когда урок делают заново.`);
    else if (!id || !own.has(id))
      add(path, `Пункт ${r.entry} этот урок не давал: убирать его нельзя.`);
    else if ([...edit.updateEntries, ...edit.upsertAngles].some((x) => x.entry === r.entry))
      add(path, `Пункт ${r.entry} и написан заново, и убран: оставьте что-то одно.`);
  }
  for (const [i, u] of edit.updateEntries.entries())
    if (rewritten.has(u.entry) && !u.rule)
      add(
        `updateEntries.${i}`,
        `Пункт ${quote(entryTitle(view, edit, u.entry))} пишите заново целиком: нужен rule.`,
      );
  for (const [i, l] of edit.links.entries()) {
    if (!isEntry(l.entry) || !isEntry(l.seeAlso))
      add(
        `links.${i}`,
        `Ссылка «см. также» ${l.entry} → ${l.seeAlso} ведёт к Пункту, которого нет.`,
        { need: NEW_ENTRY },
      );
    if (l.entry === l.seeAlso) add(`links.${i}`, `Пункт ${l.entry} ссылается сам на себя.`);
  }
  for (const [i, t] of edit.createTopics.entries())
    if (!edit.createEntries.some((e) => e.topic === t.ref))
      add(`createTopics.${i}`, `В новой Теме ${quote(t.title)} нет ни одного Пункта.`, {
        need: { lists: ["createEntries"] },
      });

  // (2) No second Topic or Entry with a known title, or one that has the same stems.
  for (const [i, t] of edit.createTopics.entries()) {
    const same = view.topics.find((x) => x.section === t.section && repeatsTopic(x.title, t.title));
    if (same)
      add(`createTopics.${i}`, `Тема ${quote(t.title)} уже есть (${same.key}): дополните её.`, {
        sameAs: same.key,
      });
  }
  for (const [i, e] of edit.createEntries.entries()) {
    const same = [...view.entryById.values()].find((x) => repeatsEntry(x.title, e.title));
    if (same)
      add(`createEntries.${i}`, `Пункт ${quote(e.title)} уже есть (${same.key}): обновите его.`, {
        need: { lists: ["updateEntries", "upsertAngles"], entry: same.key },
      });
  }
  for (const [i, t] of edit.createTopics.entries()) {
    const first = edit.createTopics
      .slice(0, i)
      .find((x) => x.section === t.section && repeatsTopic(x.title, t.title));
    if (first)
      add(
        `createTopics.${i}`,
        `Тема ${quote(t.title)} повторяет новую Тему ${quote(first.title)}: оставьте одну.`,
        { sameAs: first.ref },
      );
  }
  for (const [i, e] of edit.createEntries.entries()) {
    const first = edit.createEntries.slice(0, i).find((x) => repeatsEntry(x.title, e.title));
    if (first)
      add(
        `createEntries.${i}`,
        `Пункт ${quote(e.title)} повторяет новый Пункт ${quote(first.title)}: оставьте один.`,
      );
  }

  // (3) One or two examples per Entry. The piece to remove: each example after the second, or
  // the whole of what has none. A picture may stand with no example, and so may the `simple` table
  // that code puts in place of a view.
  const counted = (list: string, none: string, title: string, count: number) => {
    const message = `У Пункта ${quote(title)} ${count} примеров: нужен один или два.`;
    if (count < 1) add(none, message);
    for (let j = 2; j < count; j++) add(`${list}.examples.${j}`, message);
  };
  const whole = wholeSheets(view, edit, rewritten);
  for (const { path, ref, sheet } of whole)
    if (
      sheet.examples.length ||
      !(noExampleNeeded.has(ref) || sheet.view?.kind === "picture" || sheet.view?.kind === "simple")
    )
      counted(path, path, sheet.title, sheet.examples.length);
  for (const [i, u] of edit.updateEntries.entries())
    if (u.examples && !rewritten.has(u.entry))
      counted(
        `updateEntries.${i}`,
        `updateEntries.${i}.examples`,
        entryTitle(view, edit, u.entry),
        u.examples.length,
      );

  // (4) Size of each new or changed Entry.
  const sized = [
    ...whole.map(({ path, sheet }) => ({ path, title: sheet.title, entry: sheet })),
    ...edit.updateEntries.flatMap((u, i) => {
      const old = view.entryByKey.get(u.entry);
      if (!old || rewritten.has(u.entry)) return [];
      return [
        {
          path: `updateEntries.${i}`,
          title: old.title,
          entry: {
            rule: u.rule ?? old.rule,
            view: u.view ?? old.view,
            table: u.table ?? old.table,
            examples: u.examples ?? old.examples,
            exceptions: u.exceptions ?? old.exceptions,
          },
        },
      ];
    }),
  ];
  for (const { path, title, entry } of sized) {
    const count = entryWords(entry);
    if (count > checks.maxEntryWords)
      add(
        path,
        `Пункт ${quote(title)} длиннее ${checks.maxEntryWords} слов (${count}). Сожмите его или разделите на два Пункта.`,
        { need: { lists: ["createEntries"] } },
      );
  }

  // (5) The sheets, when the instructions of the lesson ask for views.
  const max = checks.maxCaptionWords;
  if (max !== undefined)
    v.push(...sheetViolations(view, edit, max, materialId, noExampleNeeded, rewritten));
  return v;
}

/** (6) Plain Russian, in Russian fields only. */
export const russianViolations = (edit: TextbookEdit, checks: CodeChecks): string[] =>
  plainRussianViolations(editShape.texts(edit), checks);

/** Title of an Entry the edit refers to: existing by short id, or new by ref. */
function entryTitle(view: TextbookView, edit: TextbookEdit, ref: string): string {
  return (
    view.entryByKey.get(ref)?.title ?? edit.createEntries.find((e) => e.ref === ref)?.title ?? ref
  );
}

/** The pieces of an edit that hold text, each with that text as a small edit of its own. */
export function textPieces(edit: TextbookEdit): { path: string; own: unknown }[] {
  const entryBody = (
    list: "createEntries" | "updateEntries",
    i: number,
    e: {
      rule?: string[];
      view?: RuleView;
      table?: DigestTable;
      examples?: DigestExample[];
      exceptions?: string[];
    },
  ) => {
    const piece = (path: string, part: object) => ({
      path: `${list}.${i}.${path}`,
      own: { [list]: [part] },
    });
    return [
      ...(e.rule ?? []).map((line, j) => piece(`rule.${j}`, { rule: [line] })),
      // A view is one piece.
      ...(e.view ? [piece("view", { view: e.view })] : []),
      ...(e.table
        ? [
            piece("table", { table: { columns: e.table.columns } }),
            ...e.table.rows.map((row, j) => piece(`table.rows.${j}`, { table: { rows: [row] } })),
          ]
        : []),
      ...(e.examples ?? []).map((x, j) => piece(`examples.${j}`, { examples: [x] })),
      ...(e.exceptions ?? []).map((x, j) => piece(`exceptions.${j}`, { exceptions: [x] })),
    ];
  };
  return [
    ...edit.createTopics.map((t, i) => ({
      path: `createTopics.${i}`,
      own: { createTopics: [{ title: t.title }] },
    })),
    ...edit.createEntries.flatMap((e, i) => [
      { path: `createEntries.${i}`, own: { createEntries: [{ title: e.title }] } },
      // A piece of its own: a trim of a faulted name keeps the rule, which then takes its title.
      ...(e.mistakeName
        ? [
            {
              path: `createEntries.${i}.mistakeName`,
              own: { createEntries: [{ mistakeName: e.mistakeName }] },
            },
          ]
        : []),
      ...entryBody("createEntries", i, e),
    ]),
    ...edit.updateEntries.flatMap((u, i) => entryBody("updateEntries", i, u)),
    ...edit.upsertAngles.map((a, i) => ({
      path: `upsertAngles.${i}`,
      own: { upsertAngles: [{ heading: a.heading, text: a.text }] },
    })),
  ];
}

/**
 * Applies a checked edit in one D1 batch and returns the titles of the Entries it touched, in
 * order. A new or updated Entry remembers this Material as a source of its rule; an Angle carries its
 * own Material, and this Material's earlier Angle of the Entry is replaced. The new words of the
 * lesson go into the Dictionary and «Слова» of its «Конспект» in the same batch. With `redo` the edit takes the place of all this lesson
 * gave: its words change, its Angles go, an Entry whose rule it gave is written anew, a dropped Entry
 * loses its source mark, and then an Entry with no other lesson and a Topic with no Entry go.
 */
export async function applyEdit(
  env: Env,
  view: TextbookView,
  edit: TextbookEdit,
  ctx: {
    profileId: string;
    /** The Profile's language, for the rules of its words. */
    languageCode: LanguageCode;
    materialId: string;
    edition: string;
    applyKey: string;
    digest: Digest;
    /** The words of the lesson, with their rules applied (lessonWords.ts). */
    words: readonly LessonWord[];
    /** The known words that the writer named (`lessonChange`). */
    named: readonly string[];
    /** Changes of the caller that go in the same batch: what a redo replaces with this edit. */
    alongside?: readonly BatchItem<"sqlite">[];
    /** Set when the lesson is made again (`redoWordStatements`). */
    redo?: { forgetHelp: ForgetHelp };
  },
): Promise<string[]> {
  const d = drizzle(env.DB);
  // A Workflow repeats a step whose result it did not record; the batch may have gone through.
  const [[done], dictionaryTopics, dictionaryWords, ...links] = await d.batch([
    d
      .select({ applyKey: textbookEdit.applyKey, touched: textbookEdit.touched })
      .from(textbookEdit)
      .where(eq(textbookEdit.materialId, ctx.materialId)),
    ...dictionaryStatements(d, ctx.profileId),
    ...linkStatements(d, ctx.materialId),
  ]);
  if (done?.applyKey === ctx.applyKey) return JSON.parse(done.touched) as string[];
  const dictionary = { topics: dictionaryTopics, words: dictionaryWords };
  const lesson = lessonChange(d, {
    rows: dictionary,
    links,
    materialId: ctx.materialId,
    language: ctx.languageCode,
    digest: ctx.digest,
    words: ctx.words,
    named: ctx.named,
  });
  const redone =
    ctx.redo &&
    (await redoWordStatements(d, dictionary, {
      materialId: ctx.materialId,
      words: lesson.words,
      used: lesson.used,
      forgetHelp: ctx.redo.forgetHelp,
    }));

  const topicIds = new Map<string, string>();
  const entryIds = new Map<string, string>();
  // An edit written before an update can name a Topic or an Entry of a Section that is gone. The
  // view has none of them, so what the edit does with them is skipped.
  const topicOf = (ref: string) => view.topicByKey.get(ref)?.id ?? topicIds.get(ref);
  const entryOf = (ref: string) => view.entryByKey.get(ref)?.id ?? entryIds.get(ref);

  const nextTopic = new Map<string, number>();
  for (const t of view.topics)
    nextTopic.set(t.section, Math.max(nextTopic.get(t.section) ?? 0, t.position + 1));
  const nextEntry = new Map(
    view.topics.map((t) => [t.id, Math.max(-1, ...t.entries.map((e) => e.position)) + 1]),
  );

  const touched: string[] = [];
  const touch = (title: string) => {
    if (!touched.includes(title)) touched.push(title);
  };
  const source = (entryId: string) =>
    d
      .insert(textbookEntrySource)
      .values({ entryId, materialId: ctx.materialId })
      .onConflictDoNothing();

  const statements = [];
  const rewritten = rewrittenEntries(view, ctx.materialId, ctx.redo !== undefined);
  // Every Angle of this lesson goes; those written again come back with `upsertAngles`.
  if (ctx.redo)
    statements.push(d.delete(textbookAngle).where(eq(textbookAngle.materialId, ctx.materialId)));
  // Before the writes of the edit: what it writes itself takes the place of the cleaned text.
  statements.push(...cleanedStatements(d, view, edit, rewritten));
  for (const t of edit.createTopics) {
    const id = crypto.randomUUID();
    topicIds.set(t.ref, id);
    const position = nextTopic.get(t.section) ?? 0;
    nextTopic.set(t.section, position + 1);
    statements.push(
      d
        .insert(textbookTopic)
        .values({ id, profileId: ctx.profileId, section: t.section, title: t.title, position }),
    );
  }
  for (const e of edit.createEntries) {
    const topicId = topicOf(e.topic);
    if (!topicId) continue;
    const id = crypto.randomUUID();
    entryIds.set(e.ref, id);
    const position = nextEntry.get(topicId) ?? 0;
    nextEntry.set(topicId, position + 1);
    statements.push(
      d.insert(textbookEntry).values({
        id,
        topicId,
        title: e.title,
        rule: JSON.stringify(e.rule),
        viewJson: e.view ? JSON.stringify(e.view) : null,
        tableJson: e.table ? JSON.stringify(e.table) : null,
        examples: JSON.stringify(e.examples),
        exceptions: e.exceptions ? JSON.stringify(e.exceptions) : null,
        position,
        mistakeName: e.mistakeName?.trim() || e.title,
      }),
      source(id),
    );
    touch(e.title);
  }
  for (const u of edit.updateEntries) {
    const old = view.entryByKey.get(u.entry);
    if (!old) continue;
    // A rewrite leaves nothing of the old sheet; the id stays, and so does the rule progress.
    const set = {
      ...(rewritten.has(u.entry)
        ? { rule: "[]", viewJson: null, tableJson: null, examples: "[]", exceptions: null }
        : {}),
      ...(u.rule ? { rule: JSON.stringify(u.rule) } : {}),
      ...(u.view ? { viewJson: JSON.stringify(u.view) } : {}),
      ...(u.table ? { tableJson: JSON.stringify(u.table) } : {}),
      ...(u.examples ? { examples: JSON.stringify(u.examples) } : {}),
      ...(u.exceptions ? { exceptions: JSON.stringify(u.exceptions) } : {}),
    };
    // A changed explanation asks for its tenses again (ruleTenses.ts); new examples do not.
    const explained = rewritten.has(u.entry) || u.rule || u.view || u.table || u.exceptions;
    if (Object.keys(set).length)
      statements.push(
        d
          .update(textbookEntry)
          .set(explained ? { ...set, tenses: null } : set)
          .where(eq(textbookEntry.id, old.id)),
      );
    statements.push(source(old.id));
    touch(old.title);
  }
  for (const a of edit.upsertAngles) {
    const entryId = entryOf(a.entry);
    if (!entryId) continue;
    const row = { heading: a.heading, text: a.text };
    statements.push(
      d
        .insert(textbookAngle)
        .values({ entryId, materialId: ctx.materialId, ...row })
        .onConflictDoUpdate({
          target: [textbookAngle.entryId, textbookAngle.materialId],
          set: row,
        }),
    );
    touch(entryTitle(view, edit, a.entry));
  }
  for (const r of edit.removeAngles) {
    const entryId = entryOf(r.entry);
    if (!entryId) continue;
    statements.push(
      d
        .delete(textbookAngle)
        .where(
          and(eq(textbookAngle.entryId, entryId), eq(textbookAngle.materialId, ctx.materialId)),
        ),
    );
    touch(entryTitle(view, edit, r.entry));
  }
  for (const r of edit.dropEntries ?? []) {
    const entryId = view.entryByKey.get(r.entry)?.id;
    if (!entryId) continue;
    statements.push(
      d
        .delete(textbookEntrySource)
        .where(
          and(
            eq(textbookEntrySource.entryId, entryId),
            eq(textbookEntrySource.materialId, ctx.materialId),
          ),
        ),
    );
  }
  for (const l of edit.links) {
    const entryId = entryOf(l.entry);
    const seeAlsoId = entryOf(l.seeAlso);
    if (!entryId || !seeAlsoId) continue;
    statements.push(d.insert(textbookLink).values({ entryId, seeAlsoId }).onConflictDoNothing());
    touch(entryTitle(view, edit, l.entry));
  }
  const row = {
    edit: JSON.stringify(edit),
    playbookEdition: ctx.edition,
    applyKey: ctx.applyKey,
    touched: JSON.stringify(touched),
    digest: JSON.stringify(lesson.digest),
    appliedAt: new Date(),
  };
  await d.batch([
    d
      .insert(textbookEdit)
      .values({ materialId: ctx.materialId, ...row })
      .onConflictDoUpdate({ target: textbookEdit.materialId, set: row }),
    ...(ctx.alongside ?? []),
    // After `alongside`, which puts the new «Конспект» of a redo in place.
    d
      .update(materialDigest)
      .set({ digest: JSON.stringify(lesson.digest) })
      .where(eq(materialDigest.materialId, ctx.materialId)),
    ...statements,
    // After the inserts: a Topic that got a new Entry stays.
    ...(ctx.redo ? emptyTextbookStatements(d, ctx.profileId) : []),
    ...(redone?.statements ?? []),
    ...addWordStatements(
      d,
      dictionary,
      lesson.words.map((w) => ({
        ...w,
        topic: chosenTopic(w.topic),
        materialIds: [ctx.materialId],
      })),
      {
        profileId: ctx.profileId,
        listed: listedKeys(lesson.digest, ctx.languageCode),
        replaced: redone?.replaced,
      },
    ),
    ...lesson.links,
  ]);
  return touched;
}

/**
 * The writes of the Entries that the edit changes or gives an Angle, and that the reader cleaned:
 * their explanation and exceptions as the reader left them, so no quoted wrong phrase stays stored.
 * A rewritten Entry takes nothing old but the Angles of other lessons.
 */
function cleanedStatements(
  d: DrizzleD1Database,
  view: TextbookView,
  edit: TextbookEdit,
  rewritten: ReadonlySet<string>,
) {
  const refs = new Set([...edit.updateEntries, ...edit.upsertAngles].map((o) => o.entry));
  return [...refs].flatMap((ref) => {
    const entry = view.entryByKey.get(ref);
    if (!entry?.cut) return [];
    const texts = {
      rule: JSON.stringify(entry.rule),
      exceptions: entry.exceptions ? JSON.stringify(entry.exceptions) : null,
    };
    const sheet = rewritten.has(ref)
      ? []
      : [d.update(textbookEntry).set(texts).where(eq(textbookEntry.id, entry.id))];
    const angles = entry.cut.angles.map(({ materialId, text }) => {
      const own = and(
        eq(textbookAngle.entryId, entry.id),
        eq(textbookAngle.materialId, materialId),
      );
      return text
        ? d.update(textbookAngle).set({ text }).where(own)
        : d.delete(textbookAngle).where(own);
    });
    return [...sheet, ...angles];
  });
}

/** The edit applied after this Material's Digest, for the Team; null when none was applied. */
export async function storedEdit(env: Env, materialId: string): Promise<TextbookEdit | null> {
  const [row] = await drizzle(env.DB)
    .select({ edit: textbookEdit.edit })
    .from(textbookEdit)
    .where(eq(textbookEdit.materialId, materialId));
  return row ? (JSON.parse(row.edit) as TextbookEdit) : null;
}

/**
 * Deletes every Entry of the Profile with no Angle and no source (with the «см. также» links to
 * it), then every Topic left without Entries.
 */
function emptyTextbookStatements(d: DrizzleD1Database, profileId: string) {
  const profileTopics = d
    .select({ id: textbookTopic.id })
    .from(textbookTopic)
    .where(eq(textbookTopic.profileId, profileId));
  return [
    d
      .delete(textbookEntry)
      .where(
        and(
          inArray(textbookEntry.topicId, profileTopics),
          notExists(
            d
              .select({ x: textbookAngle.entryId })
              .from(textbookAngle)
              .where(eq(textbookAngle.entryId, textbookEntry.id)),
          ),
          notExists(
            d
              .select({ x: textbookEntrySource.entryId })
              .from(textbookEntrySource)
              .where(eq(textbookEntrySource.entryId, textbookEntry.id)),
          ),
        ),
      ),
    d
      .delete(textbookTopic)
      .where(
        and(
          eq(textbookTopic.profileId, profileId),
          notExists(
            d
              .select({ x: textbookEntry.id })
              .from(textbookEntry)
              .where(eq(textbookEntry.topicId, textbookTopic.id)),
          ),
        ),
      ),
  ] as const;
}

/**
 * The stored rule checks whose fix holds a text of a lesson that is gone. The cascade removes only
 * those whose cost counts on it.
 */
const forgetCheckStatement = (d: DrizzleD1Database, profileId: string) =>
  d
    .delete(ruleCheck)
    .where(
      and(
        eq(ruleCheck.profileId, profileId),
        sql`exists (select 1 from (select value from json_each(${ruleCheck.beforeJson}, '$.blocks') union all select value from json_each(${ruleCheck.beforeJson}, '$.angles')) as texts where not exists (select 1 from ${material} where ${material.id} = json_extract(texts.value, '$.materialId')))`,
      ),
    );

/**
 * Statements that take a deleted Material out of its Profile's Textbook; run them in the batch
 * right after the Material's delete, whose cascade already removed its Angles and source marks.
 * Every Entry of the Profile left with neither goes (with the «см. также» links to it), then every
 * Topic left without Entries, and the same for the words of the Dictionary; the rule checks of the
 * lesson go too. Inside the batch, so an edit that committed just before is covered.
 */
export function forgetMaterialStatements(d: DrizzleD1Database, profileId: string) {
  return [
    ...emptyTextbookStatements(d, profileId),
    ...forgetWordStatements(d, profileId),
    forgetCheckStatement(d, profileId),
  ] as const;
}

/**
 * Ids of the Entries this Material put something into, for the Learner's card. Null when the
 * Material is not this Learner's.
 */
export async function materialEntryIds(
  env: Env,
  userId: string,
  materialId: string,
): Promise<string[] | null> {
  const d = drizzle(env.DB);
  const [owned] = await d
    .select({ profileId: material.profileId })
    .from(material)
    .innerJoin(profile, eq(profile.id, material.profileId))
    .where(and(eq(material.id, materialId), eq(profile.userId, userId)));
  if (!owned) return null;
  return contributedEntries(await loadView(d, owned.profileId), materialId);
}
