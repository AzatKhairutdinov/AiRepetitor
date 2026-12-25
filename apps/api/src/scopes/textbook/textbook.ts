// The Textbook of a Profile: Sections (Playbook keys) → Topics → Entries → Angles. Reading it for
// the Learner, and everything a Textbook edit needs: the Entries a Digest touches, the request
// text, the Code Checks of an edit and applying it in one D1 batch. Shapes come from TypeSpec.
import type { LessonWord } from "@airepetitor/flows";
import { type SQLWrapper, and, asc, eq, inArray, notExists } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { type DrizzleD1Database, drizzle } from "drizzle-orm/d1";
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
  profile,
  textbookAngle,
  textbookEdit,
  textbookEntry,
  textbookEntrySource,
  textbookLink,
  textbookTopic,
} from "../../db/schema.ts";
import {
  digestText,
  markChosenStatement,
  sheetLines,
  exceptionLines,
  tableLines,
  viewCaptions,
  viewLines,
} from "../digest/index.ts";
import type { Env } from "../../shared/env.ts";
import {
  type EditPart,
  type ForgetHelp,
  type Violation,
  addWordStatements,
  chosenTopic,
  dictionaryStatements,
  forgetWordStatements,
  listedKeys,
  redoWordStatements,
} from "./dictionary.ts";
import { sheetViolations, wholeSheets } from "./sheet.ts";
import { type Playbook, currentEdition, loadPlaybook } from "../playbook/index.ts";
import { plainRussianViolations, structured, words } from "../../shared/structured.ts";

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
}

/**
 * The reads of the Textbook of a Profile (its id, or a subquery that selects it), for one D1
 * batch: topics, entries, Angles, links, Sources. Each finds its rows through subqueries, so none
 * waits for another; `buildView` turns the results into the view.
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
  ] as const;
}

async function loadView(d: DrizzleD1Database, profileId: string): Promise<TextbookView> {
  const [topics, entries, angles, links, sources] = await d.batch(viewStatements(d, [profileId]));
  return buildView({ topics, entries, angles, links, sources });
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

/** The rules of the Textbook of a Profile, in Textbook order. */
export async function textbookRules(
  d: DrizzleD1Database,
  profileId: string,
): Promise<TextbookRule[]> {
  const view = await loadView(d, profileId);
  return view.topics.flatMap((topic) =>
    topic.entries.map(({ id, topicId, title, rule, view, table, examples, exceptions }) => ({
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
}: ViewRows): TextbookView {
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
      const entry: ViewEntry = {
        key: `E${++entryNo}`,
        id: e.id,
        topicId: t.id,
        title: e.title,
        rule: JSON.parse(e.rule) as string[],
        ...(e.viewJson ? { view: JSON.parse(e.viewJson) as RuleView } : {}),
        ...(e.tableJson ? { table: JSON.parse(e.tableJson) as DigestTable } : {}),
        examples: JSON.parse(e.examples) as DigestExample[],
        ...(e.exceptions ? { exceptions: JSON.parse(e.exceptions) as string[] } : {}),
        angles: angleRows
          .filter((a) => a.entryId === e.id)
          .map((a) => ({ materialId: a.materialId, heading: a.heading, text: a.text })),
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
  const view = await loadView(d, profileId);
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
 * Entries the Digest probably touches, by title: the same title, one inside the other, or a shared
 * word stem with a block or map branch of the Digest. Closer matches first.
 */
export function touchedEntries(view: TextbookView, digest: Digest): string[] {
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
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_TOUCHED)
    .map((s) => s.id);
}

/** Entries this Material already put something into: a source of the rule or an Angle. */
export function contributedEntries(view: TextbookView, materialId: string): string[] {
  return [...view.entryById.values()]
    .filter(
      (e) => e.sources.includes(materialId) || e.angles.some((a) => a.materialId === materialId),
    )
    .map((e) => e.id);
}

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

/** How an edit writes an Entry of a lesson made again. */
const writtenAgain = (e: ViewEntry, materialId: string) =>
  e.sources.includes(materialId)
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

/** Every Topic and Entry by short id and title, by Section. */
function outline(view: TextbookView, titles: Record<TextbookSectionKey, string>): string {
  if (view.topics.length === 0) return "Учебник пока пуст.";
  return SECTION_KEYS.flatMap((key) => {
    const topics = view.topics.filter((t) => t.section === key);
    if (!topics.length) return [];
    return [
      `## ${titles[key]} (\`${key}\`)`,
      ...topics.flatMap((t) => [
        `- ${t.key} ${quote(t.title)}`,
        ...t.entries.map((e) => `  - ${e.key} ${quote(e.title)}`),
      ]),
    ];
  }).join("\n");
}

/** The earlier Digest of a Material processed again; the Playbook instructions say what to do. */
export const previousDigestBlock = (previous: Digest | null) =>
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
 * again), the outline, the Entries given in full and, for a redo, the Entries of the lesson.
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

export interface EditViolation {
  /** In Russian, for the Tutor to fix. */
  message: string;
  /** The operation that holds it, as `updateEntries.0`; none for an Entry that none writes. */
  operation?: string;
}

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
    ({ path, message }) => ({ message, operation: path.split(".").slice(0, 2).join(".") }),
  );
  const leftOut = (redo ? leftOutEntries(view, edit, materialId) : []).map((e) => ({
    message: `Пункт ${e.key} ${quote(e.title)} дал этот урок, а правка его пропускает. Дайте ${writtenAgain(e, materialId)} или уберите Пункт через \`dropEntries\`.`,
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
): Violation[] {
  const v: Violation[] = [];
  const rewritten = rewrittenEntries(view, materialId, redo);
  const add = (path: string, message: string, sameAs?: string) =>
    v.push({ path, message, ...(sameAs ? { sameAs } : {}) });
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
      );
  for (const [i, u] of edit.updateEntries.entries())
    if (!view.entryByKey.has(u.entry))
      add(
        `updateEntries.${i}`,
        `Обновление ссылается на Пункт ${u.entry}, которого нет в Учебнике.`,
      );
  for (const [i, a] of edit.upsertAngles.entries())
    if (!isEntry(a.entry))
      add(
        `upsertAngles.${i}`,
        `Ракурс ${quote(a.heading)} ссылается на Пункт ${a.entry}, которого нет.`,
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
      );
    if (l.entry === l.seeAlso) add(`links.${i}`, `Пункт ${l.entry} ссылается сам на себя.`);
  }
  for (const [i, t] of edit.createTopics.entries())
    if (!edit.createEntries.some((e) => e.topic === t.ref))
      add(`createTopics.${i}`, `В новой Теме ${quote(t.title)} нет ни одного Пункта.`);

  // (2) No second Topic or Entry with a known title, or one that has the same stems.
  for (const [i, t] of edit.createTopics.entries()) {
    const same = view.topics.find((x) => x.section === t.section && repeatsTopic(x.title, t.title));
    if (same)
      add(
        `createTopics.${i}`,
        `Тема ${quote(t.title)} уже есть (${same.key}): дополните её.`,
        same.key,
      );
  }
  for (const [i, e] of edit.createEntries.entries()) {
    const same = [...view.entryById.values()].find((x) => repeatsEntry(x.title, e.title));
    if (same)
      add(`createEntries.${i}`, `Пункт ${quote(e.title)} уже есть (${same.key}): обновите его.`);
  }
  for (const [i, t] of edit.createTopics.entries()) {
    const first = edit.createTopics
      .slice(0, i)
      .find((x) => x.section === t.section && repeatsTopic(x.title, t.title));
    if (first)
      add(
        `createTopics.${i}`,
        `Тема ${quote(t.title)} повторяет новую Тему ${quote(first.title)}: оставьте одну.`,
        first.ref,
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

/** The edit as plain text, Entries named by title, for the Methodologist. */
export function editText(
  view: TextbookView,
  titles: Record<TextbookSectionKey, string>,
  edit: TextbookEdit,
): string {
  const lines = editParts(view, titles, edit).map((p) => p.line);
  return lines.join("\n").trim() || "Правка пустая: добавить нечего.";
}

/** The text of an edit line by line, each line with the piece of the edit it shows. */
export function editParts(
  view: TextbookView,
  titles: Record<TextbookSectionKey, string>,
  edit: TextbookEdit,
): EditPart[] {
  const parts: EditPart[] = [];
  const gap = () => parts.push({ path: null, line: "" });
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
    const path = `${list}.${i}`;
    for (const [j, line] of (e.rule ?? []).entries())
      parts.push({
        path: `${path}.rule.${j}`,
        line,
        values: [line],
        own: { [list]: [{ rule: [line] }] },
      });
    // A view is one piece: a remark about any of its lines is about the whole view.
    for (const [j, line] of (e.view ? viewLines({ view: e.view }) : []).entries())
      parts.push({
        path: `${path}.view`,
        line,
        ...(j === 0 ? { own: { [list]: [{ view: e.view }] } } : {}),
      });
    if (e.table) {
      const [head = "", ...rows] = tableLines(e.table);
      const { columns } = e.table;
      parts.push({ path: `${path}.table`, line: head, own: { [list]: [{ table: { columns } }] } });
      for (const [j, row] of e.table.rows.entries())
        parts.push({
          path: `${path}.table.rows.${j}`,
          line: rows[j] ?? "",
          own: { [list]: [{ table: { rows: [row] } }] },
        });
    }
    for (const [j, x] of (e.examples ?? []).entries()) {
      const both = `${x.target} — ${x.translation}`;
      parts.push({
        path: `${path}.examples.${j}`,
        line: `- ${both}`,
        values: [x.target, x.translation, both],
        own: { [list]: [{ examples: [x] }] },
      });
    }
    for (const [j, x] of (e.exceptions ?? []).entries())
      parts.push({
        path: `${path}.exceptions.${j}`,
        line: `Исключение: ${x}`,
        values: [x],
        own: { [list]: [{ exceptions: [x] }] },
      });
  };
  for (const [i, t] of edit.createTopics.entries()) {
    parts.push({
      path: `createTopics.${i}`,
      line: `## Новая Тема ${quote(t.title)} в Разделе ${quote(titles[t.section])}`,
      values: [t.title],
      own: { createTopics: [{ title: t.title }] },
    });
    gap();
  }
  for (const [i, e] of edit.createEntries.entries()) {
    const topic = view.topicByKey.get(e.topic)?.title ?? newTopicTitle(edit, e.topic);
    parts.push({
      path: `createEntries.${i}`,
      line: `## Новый Пункт ${quote(e.title)} в Теме ${quote(topic)}`,
      values: [e.title],
      own: { createEntries: [{ title: e.title }] },
    });
    entryBody("createEntries", i, e);
    gap();
  }
  for (const [i, u] of edit.updateEntries.entries()) {
    const title = entryTitle(view, edit, u.entry);
    parts.push({
      path: `updateEntries.${i}`,
      line: `## Обновлён Пункт ${quote(title)}`,
      values: [title],
    });
    entryBody("updateEntries", i, u);
    gap();
  }
  for (const [i, a] of edit.upsertAngles.entries()) {
    const path = `upsertAngles.${i}`;
    const own = { upsertAngles: [{ heading: a.heading, text: a.text }] };
    const title = quote(entryTitle(view, edit, a.entry));
    parts.push(
      {
        path,
        line: `## Ракурс к Пункту ${title}: ${quote(a.heading)}`,
        values: [a.heading],
        own,
      },
      { path, line: a.text, values: [a.text], own },
    );
    gap();
  }
  for (const [i, r] of edit.removeAngles.entries()) {
    parts.push({
      path: `removeAngles.${i}`,
      line: `## Убран Ракурс этого материала у Пункта ${quote(entryTitle(view, edit, r.entry))}`,
    });
    gap();
  }
  for (const [i, r] of (edit.dropEntries ?? []).entries()) {
    const title = entryTitle(view, edit, r.entry);
    parts.push({
      path: `dropEntries.${i}`,
      line: `## Урок больше не даёт Пункт ${quote(title)}`,
      values: [title],
    });
    gap();
  }
  for (const [i, l] of edit.links.entries())
    parts.push({
      path: `links.${i}`,
      line: `- См. также: ${quote(entryTitle(view, edit, l.entry))} → ${quote(entryTitle(view, edit, l.seeAlso))}`,
    });
  return parts;
}

const newTopicTitle = (edit: TextbookEdit, ref: string) =>
  edit.createTopics.find((t) => t.ref === ref)?.title ?? ref;

/** Entries the edit touches before it, for the Methodologist: changed, dropped or with an Angle. */
export function entriesBefore(view: TextbookView, edit: TextbookEdit, materialId: string): string {
  const keys = new Set([
    ...edit.updateEntries.map((u) => u.entry),
    ...edit.upsertAngles.map((a) => a.entry),
    ...edit.removeAngles.map((a) => a.entry),
    ...(edit.dropEntries ?? []).map((r) => r.entry),
  ]);
  const entries = [...keys].flatMap((k) => view.entryByKey.get(k) ?? []);
  return entries.length ? entries.map((e) => entryBlock(view, e, materialId)).join("\n\n") : "Нет.";
}

/**
 * Applies a checked edit in one D1 batch and returns the titles of the Entries it touched, in
 * order. A new or updated Entry remembers this Material as a source of its rule; an Angle carries its
 * own Material, and this Material's earlier Angle of the Entry is replaced. The words of the lesson
 * go into the Dictionary in the same batch. With `redo` the edit takes the place of all this lesson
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
    /** The row id of the version this edit is; it is marked as chosen in the same batch. */
    chosenVersion: string;
    digest: Digest;
    /** The words of the lesson, with their rules applied (lessonWords.ts). */
    words: readonly LessonWord[];
    /** Changes of the caller that go in the same batch: what a redo replaces with this edit. */
    alongside?: readonly BatchItem<"sqlite">[];
    /** Set when the lesson is made again (`redoWordStatements`). */
    redo?: { forgetHelp: ForgetHelp };
  },
): Promise<string[]> {
  const d = drizzle(env.DB);
  // A Workflow repeats a step whose result it did not record; the batch may have gone through.
  const [[done], dictionaryTopics, dictionaryWords] = await d.batch([
    d
      .select({ applyKey: textbookEdit.applyKey, touched: textbookEdit.touched })
      .from(textbookEdit)
      .where(eq(textbookEdit.materialId, ctx.materialId)),
    ...dictionaryStatements(d, ctx.profileId),
  ]);
  if (done?.applyKey === ctx.applyKey) return JSON.parse(done.touched) as string[];
  const dictionary = { topics: dictionaryTopics, words: dictionaryWords };
  const redone =
    ctx.redo &&
    (await redoWordStatements(d, dictionary, {
      materialId: ctx.materialId,
      words: ctx.words,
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
    if (Object.keys(set).length)
      statements.push(d.update(textbookEntry).set(set).where(eq(textbookEntry.id, old.id)));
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
    digest: JSON.stringify(ctx.digest),
    appliedAt: new Date(),
  };
  await d.batch([
    d
      .insert(textbookEdit)
      .values({ materialId: ctx.materialId, ...row })
      .onConflictDoUpdate({ target: textbookEdit.materialId, set: row }),
    markChosenStatement(d, ctx.chosenVersion),
    ...(ctx.alongside ?? []),
    ...statements,
    // After the inserts: a Topic that got a new Entry stays.
    ...(ctx.redo ? emptyTextbookStatements(d, ctx.profileId) : []),
    ...(redone?.statements ?? []),
    ...addWordStatements(
      d,
      dictionary,
      ctx.words.map((w) => ({
        ...w,
        topic: chosenTopic(w.topic),
        materialIds: [ctx.materialId],
      })),
      {
        profileId: ctx.profileId,
        listed: listedKeys(ctx.digest, ctx.languageCode),
        replaced: redone?.replaced,
      },
    ),
  ]);
  return touched;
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
 * Statements that take a deleted Material out of its Profile's Textbook; run them in the batch
 * right after the Material's delete, whose cascade already removed its Angles and source marks.
 * Every Entry of the Profile left with neither goes (with the «см. также» links to it), then every
 * Topic left without Entries, and the same for the words of the Dictionary. Inside the batch, so an
 * edit that committed just before is covered.
 */
export function forgetMaterialStatements(d: DrizzleD1Database, profileId: string) {
  return [...emptyTextbookStatements(d, profileId), ...forgetWordStatements(d, profileId)] as const;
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
