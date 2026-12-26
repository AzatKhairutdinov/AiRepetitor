// The Digest of a Material («Карта материала»): its JSON Schema for the model, reading the
// model's answer, the Code Checks (content/checks.yaml), what code repairs before them, which items
// a fix writes again, what code drops or turns into a simple table when a rule view stays wrong, the
// short lines of a retelling and the plain text the Methodologist reads. The shape comes from the
// TypeSpec model `Digest`; nothing here restates it.
import { pointPieces, pointStarts } from "@airepetitor/formats/phrases";
import { PICTURE_PLACES } from "@airepetitor/formats/pictures";
import { wordGroups } from "@airepetitor/formats/words";
import type {
  CodeChecks,
  Digest,
  DigestBlock,
  DigestExample,
  DigestTable,
  DigestWord,
  LessonWordAnswer,
  RuleFormula,
  RuleView,
  RuleViewKind,
  TableCell,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { MaterialsGetDigestResponse as DigestSchema } from "../../../../../libs/contract/src/server/api.zod.ts";
import {
  type TextField,
  plainRussianViolations,
  sentences,
  structured,
  words,
} from "../../shared/structured.ts";
import { builtFromParts } from "./formula.ts";

/** The Digest shape, for the walk of its text fields. */
const digestShape = structured<Digest>("digest", DigestSchema);

/** The most sentences of the explanation of a rule, which stands behind «Почему?». */
export const MAX_WHY_SENTENCES = 3;

/** The interface is Russian, so a caption with Cyrillic letters is a Russian one. */
const RUSSIAN = /\p{Script=Cyrillic}/u;

/** An edition with a caption limit asks for rule views; an older one asks for none. */
export const asksForViews = (checks: CodeChecks) => checks.maxCaptionWords !== undefined;

export const cellText = (cell: TableCell) => cell.segments.map((s) => s.text).join("");

/** The table of a rule: that of its view or, in a lesson written before the views, its own. */
export const ruleTable = (block: Pick<DigestBlock, "view" | "table">) =>
  block.view?.table ?? block.table;

/** The marked parts of an example that stand in it letter for letter. */
export const pointsOf = (example: DigestExample) =>
  (example.marked ?? []).filter((part) => part && example.target.includes(part));

/** An example without its marked parts, which repeat words of `target`. */
const unmarked = ({ target, translation }: DigestExample) => ({ target, translation });

export const tooLong = (caption: string, max: number) =>
  RUSSIAN.test(caption) && words(caption).length > max;

/** For each kind that the Tutor writes: its part of the view, and what that part must hold. */
const VIEW_KINDS: Record<
  Exclude<RuleViewKind, "simple" | "lines">,
  { part: keyof RuleView; needs: string; drawn: (view: RuleView) => boolean }
> = {
  table: { part: "table", needs: "таблицу со строками", drawn: (v) => !!v.table?.rows.length },
  fork: {
    part: "fork",
    needs: "вопрос и хотя бы две ветки",
    drawn: (v) => (v.fork?.branches.length ?? 0) > 1,
  },
  formula: {
    part: "formulas",
    needs: "формулы с частями",
    drawn: (v) => !!v.formulas?.length && v.formulas.every((f) => f.parts.length),
  },
  picture: { part: "picture", needs: "части картинки", drawn: (v) => !!v.picture?.length },
  scale: {
    part: "scale",
    needs: "хотя бы две ступени",
    drawn: (v) => (v.scale?.length ?? 0) > 1,
  },
};

/** The kind of a view; none for a kind that only code makes. */
const writtenKind = ({ kind }: RuleView) =>
  kind === "simple" || kind === "lines" ? undefined : VIEW_KINDS[kind];

const formulaText = ({ parts, result }: RuleFormula) =>
  [parts.map((p) => p.text).join(" + "), ...(result ? [result] : [])].join(" → ");

/** The formulas that the page draws: those of a formula view and those beside a table. */
const drawnFormulas = ({ view }: DigestBlock) =>
  view?.kind === "formula" || view?.kind === "table" ? (view.formulas ?? []) : [];

/** A view without its wrong formulas; an emptied list goes too. */
function filtered(view: RuleView, formula: (f: RuleFormula) => boolean): RuleView {
  if (!view.formulas) return view;
  const { formulas, ...rest } = view;
  const left = formulas.filter(formula);
  return left.length ? { ...view, formulas: left } : rest;
}

/** A view without its wrong formulas. */
export const soundView = (view: RuleView) => filtered(view, builtFromParts);

/**
 * A view as code mends it at the fix limit: a table loses its wrong formulas. A formula view stays
 * as written and becomes a simple table.
 */
export const mendedView = (view: RuleView) => (view.kind === "formula" ? view : soundView(view));

/** Every short text of a view, which the page shows as a caption. */
export const viewCaptions = ({ table, formulas, fork, picture, scale }: RuleView) => [
  ...(table ? [...table.columns, ...table.rows.flat().map(cellText)] : []),
  ...(formulas ?? []).flatMap((f) => [...f.parts.map((p) => p.text), f.result ?? ""]),
  ...(fork ? [fork.question, ...fork.branches.flatMap((b) => [b.label, b.form])] : []),
  ...[...(picture ?? []), ...(scale ?? [])].flatMap((m) => [m.form, m.caption]),
];

/** The right forms of a view outside its table, each with its Russian caption if it has one. */
export function viewForms({ formulas, fork, picture, scale }: Partial<RuleView>): {
  form: string;
  caption?: string;
}[] {
  return [
    ...(formulas ?? []).map((f) => ({ form: formulaText(f) })),
    ...(fork?.branches ?? []).map((b) => ({ form: b.form, caption: b.label })),
    ...[...(picture ?? []), ...(scale ?? [])].map(({ form, caption }) => ({ form, caption })),
  ];
}

/**
 * What is wrong with the view of a rule. A view that stays wrong becomes a simple table. `place`
 * names the rule in the messages.
 */
export function viewFaults(
  block: DigestBlock,
  max: number,
  place = `В блоке «${block.title}»`,
): string[] {
  const { view } = block;
  const kind = view && writtenKind(view);
  if (!view || !kind)
    return [`${place} нет вида правила: заполните view — kind по типу правила и часть этого вида.`];
  if (!kind.drawn(view))
    return [
      `${place} нет вида правила: у kind "${view.kind}" заполните view.${kind.part} — ${kind.needs}.`,
    ];
  return [
    // Only a picture may stand with no example sentence.
    ...(block.examples.length || view.kind === "picture"
      ? []
      : [`${place} вид без примеров: добавьте в examples примеры правила.`]),
    ...viewCaptions(view)
      .filter((caption) => tooLong(caption, max))
      .map((caption) => `${place} подпись длиннее ${max} слов: «${caption}». Сократите подпись.`),
    ...drawnFormulas(block)
      .filter((f) => !builtFromParts(f))
      .map(
        (f) =>
          `${place} формула «${formulaText(f)}» не собирается из своих частей: в result нужна каждая часть на изучаемом языке или её форма. Исправьте parts или result.`,
      ),
  ];
}

/** The examples that the branches of a fork name. */
const branchExamples = ({ view }: DigestBlock) => view?.fork?.branches.map((b) => b.example) ?? [];

/** What is wrong with the explanation and the examples of a rule. */
function ruleFaults(block: DigestBlock): string[] {
  const faults: string[] = [];
  const count = block.rules.flatMap(sentences).length;
  if (count > MAX_WHY_SENTENCES)
    faults.push(
      `В блоке «${block.title}» объяснение длиннее трёх предложений (${count}). Оставьте в rules два-три.`,
    );
  for (const named of branchExamples(block))
    if (!block.examples.some((e) => e.target === named))
      faults.push(
        `В блоке «${block.title}» примера ветки «${named}» нет в examples: впишите в ветку target примера, буква в букву.`,
      );
  for (const example of block.examples) {
    const points = pointsOf(example);
    if (!example.marked?.length || points.length < example.marked.length)
      faults.push(
        `В блоке «${block.title}» нет метки в примере «${example.target}»: впишите в marked его часть, буква в букву.`,
      );
    for (const part of points)
      if (!pointStarts(example.target, part).length)
        faults.push(
          `В блоке «${block.title}» часть «${part}» стоит в примере «${example.target}» несколько раз: впишите в marked часть длиннее, например всё слово.`,
        );
  }
  return faults;
}

/** The headings of the topics of words, each once. */
const wordTopics = (words: readonly DigestWord[]) => [
  ...new Set(words.flatMap((w) => (w.group?.topic ? [w.group.topic] : []))),
];

/** A word without its group. */
const ungrouped = ({ word, translation, note }: DigestWord): DigestWord => ({
  word,
  translation,
  ...(note ? { note } : {}),
});

/**
 * The item of the writer's answer that holds a violation, which a fix writes again: `about`, a
 * branch of the map by its block, a block by its id, a word or a lesson word by its text, or a topic
 * of words by its name.
 */
type DigestPart =
  | "about"
  | `map.${string}`
  | `blocks.${string}`
  | `words.${string}`
  | `topics.${string}`
  | `lessonWords.${string}`;

/** A draft as a fix takes it: a Digest, from the writer with the words of the lesson. */
type Draft = Digest & { lessonWords?: LessonWordAnswer[]; knownWords?: string[] };

/** The word with its article before it, as «Слова» shows it: «la mesa», «l'amico». */
function withArticle(word: string, article: string): string {
  const head = /['’]$/.test(article) || !article ? article : `${article} `;
  return word.toLowerCase().startsWith(head.toLowerCase()) ? word : head + word;
}

/** «Слова» of «Конспект»: the words of the lesson that go into «Словарь» (ADR 0050). */
export const wordList = (
  lessonWords: readonly Pick<
    LessonWordAnswer,
    "word" | "article" | "translation" | "note" | "group"
  >[],
): DigestWord[] =>
  lessonWords.map(({ word, article, translation, note, group }) => ({
    word: withArticle(word.trim(), article?.trim() ?? ""),
    translation: translation.trim(),
    ...(note ? { note } : {}),
    ...(group ? { group } : {}),
  }));

export interface DigestViolation {
  /** In Russian, for the Tutor to fix. */
  message: string;
  /** None when no one item holds it, as with a Digest too long for its blocks to make up. */
  part?: DigestPart;
}

/** The messages of the violations of a Digest or of an edit, each once. */
export const violationTexts = (violations: readonly { message: string }[]) => [
  ...new Set(violations.map((v) => v.message)),
];

const inPart = (part: DigestPart, messages: readonly string[]): DigestViolation[] =>
  messages.map((message) => ({ message, part }));

/** The checks of a lesson with rule views: it shows captions, not paragraphs. */
function viewViolations(digest: Digest, max: number): DigestViolation[] {
  return [
    ...digest.blocks.flatMap((block) =>
      inPart(`blocks.${block.id}`, [...viewFaults(block, max), ...ruleFaults(block)]),
    ),
    ...digest.words.flatMap((w) =>
      inPart(
        `words.${w.word}`,
        w.note && tooLong(w.note, max)
          ? [`Пояснение к слову «${w.word}» длиннее ${max} слов. Сократите подпись.`]
          : [],
      ),
    ),
    ...wordTopics(digest.words).flatMap((topic) =>
      inPart(
        `topics.${topic}`,
        tooLong(topic, max)
          ? [`Название темы слов «${topic}» длиннее ${max} слов. Сократите подпись.`]
          : [],
      ),
    ),
  ];
}

/** For each block, its formulas that an earlier block already has, each with that block. */
function repeatedFormulas(blocks: readonly DigestBlock[]) {
  const first = new Map<string, DigestBlock>();
  return blocks.map((block) => {
    const repeated = new Map<RuleFormula, DigestBlock>();
    for (const formula of drawnFormulas(block)) {
      const text = formulaText(formula).toLowerCase();
      const earlier = first.get(text);
      if (!earlier) first.set(text, block);
      else if (earlier !== block) repeated.set(formula, earlier);
    }
    return repeated;
  });
}

/**
 * The text fields of each item, in reading order, with the words that name the item in a message. The
 * main phrases and the marked parts repeat words of other fields: they are not counted and not
 * checked again. The words of one topic repeat its heading, which counts once.
 */
function partTexts(digest: Digest): { part: DigestPart; place: string; texts: TextField[] }[] {
  const of = (part: Partial<Digest>) => digestShape.texts(part as Digest);
  return [
    { part: "about", place: "«О чём материал»", texts: of({ about: digest.about }) },
    ...digest.map.map((m) => ({
      part: `map.${m.blockId}` as const,
      place: `Ветка карты «${m.title}»`,
      texts: of({ map: [m] }),
    })),
    ...digest.blocks.map((b) => ({
      part: `blocks.${b.id}` as const,
      place: `Блок «${b.title}»`,
      texts: of({ blocks: [{ ...b, examples: b.examples.map(unmarked) }] }),
    })),
    ...digest.words.map((w) => ({
      part: `words.${w.word}` as const,
      place: `Слово «${w.word}»`,
      texts: of({ words: [ungrouped(w)] }),
    })),
    ...wordTopics(digest.words).map((text) => ({
      part: `topics.${text}` as const,
      place: `Тема слов «${text}»`,
      texts: [{ text, target: false }],
    })),
  ];
}

/**
 * The violations of a Digest over the word limit: one for each of its longest blocks, until they hold
 * twice the extra words. They share one message, which says the least that each of them loses, so the
 * length counts as one fault. When the blocks hold too little, no one item is at fault.
 */
function lengthViolations(
  blocks: readonly { block: DigestBlock; size: number }[],
  total: number,
  max: number,
): DigestViolation[] {
  const excess = total - max;
  const longest: (typeof blocks)[number][] = [];
  let held = 0;
  for (const sized of blocks.toSorted((a, b) => b.size - a.size)) {
    if (held >= 2 * excess) break;
    longest.push(sized);
    held += sized.size;
  }
  const over = `Конспект длиннее ${max} слов (${total}).`;
  if (held <= excess) return [{ message: `${over} Сократите: оставьте главное.` }];
  const cuts = longest.map(
    ({ block, size }) => `«${block.title}» — ${Math.ceil((excess * size) / held)}`,
  );
  const message = `${over} Сократите эти блоки. Сколько слов убрать самое меньшее: ${cuts.join(", ")}.`;
  return longest.map(({ block }) => ({ message, part: `blocks.${block.id}` }));
}

/** Code Check violations, each with the item that holds it; empty when the Digest passes. */
export function runCodeChecks(digest: Digest, checks: CodeChecks): DigestViolation[] {
  const violations: DigestViolation[] = [];

  // (1) Every branch of the map leads to a block, every block is on the map.
  const blockIds = new Set(digest.blocks.map((b) => b.id));
  const mapped = new Set(digest.map.map((m) => m.blockId));
  for (const item of digest.map)
    if (!blockIds.has(item.blockId))
      violations.push({
        message: `Ветка карты «${item.title}» ведёт к блоку ${item.blockId}, которого нет.`,
        part: `map.${item.blockId}`,
      });
  for (const block of digest.blocks)
    if (!mapped.has(block.id))
      violations.push({
        message: `Блока «${block.title}» нет на карте материала.`,
        part: `map.${block.id}`,
      });
  if (blockIds.size !== digest.blocks.length)
    violations.push({ message: "У блоков повторяется id: у каждого блока свой id." });

  const texts = partTexts(digest);
  // (2) Length of the whole Digest. A branch of a fork repeats an example, which counts once.
  const wordCount = (fields: readonly TextField[]) =>
    fields.reduce((sum, t) => sum + words(t.text).length, 0);
  const repeatedCount = (block: DigestBlock) => words(branchExamples(block).join(" ")).length;
  const total =
    wordCount(texts.flatMap((p) => p.texts)) -
    digest.blocks.reduce((sum, b) => sum + repeatedCount(b), 0);
  if (total > checks.maxWords) {
    const sized = digest.blocks.map((block) => ({
      block,
      size:
        wordCount(texts.find((p) => p.part === `blocks.${block.id}`)!.texts) - repeatedCount(block),
    }));
    violations.push(...lengthViolations(sized, total, checks.maxWords));
  }

  // (3) Plain Russian, in Russian fields only.
  for (const { part, place, texts: fields } of texts)
    violations.push(
      ...inPart(
        part,
        plainRussianViolations(fields, checks).map((message) => `${place}. ${message}`),
      ),
    );
  // (4) Rule views, when the instructions of the lesson ask for them.
  if (checks.maxCaptionWords !== undefined)
    violations.push(...viewViolations(digest, checks.maxCaptionWords));
  // (5) A formula stands in one block.
  repeatedFormulas(digest.blocks).forEach((repeated, i) => {
    const block = digest.blocks[i]!;
    for (const [formula, earlier] of repeated)
      violations.push({
        message: `В блоке «${block.title}» формула «${formulaText(formula)}» уже есть в блоке «${earlier.title}». Уберите её или напишите другую.`,
        part: `blocks.${block.id}`,
      });
  });
  return [...new Map(violations.map((v) => [`${v.part} ${v.message}`, v])).values()];
}

/**
 * The examples of lesson words that stand in a recording only (ADR 0041): speech may be recognized
 * wrong. `isHeardOnly` is of `heardOnly` with the Source texts of the lesson.
 */
export const heardOnlyExamples = (
  lessonWords: readonly LessonWordAnswer[],
  isHeardOnly: (phrase: string) => boolean,
): DigestViolation[] =>
  lessonWords.flatMap(({ word, example }) =>
    inPart(
      `lessonWords.${word}`,
      example && isHeardOnly(example)
        ? [
            `В словах урока пример слова «${word}» есть только в записи урока: «${example}». Напишите своё новое короткое предложение или возьмите фразу из письменного файла.`,
          ]
        : [],
    ),
  );

/** The items a fix writes again, each kind by its keys; `whole` when a violation has no one item. */
export function faultedItems(violations: readonly DigestViolation[]) {
  const of = (kind: string) => [
    ...new Set(
      violations.flatMap((v) =>
        v.part?.startsWith(`${kind}.`) ? [v.part.slice(kind.length + 1)] : [],
      ),
    ),
  ];
  return {
    whole: violations.some((v) => !v.part),
    about: violations.some((v) => v.part === "about"),
    map: of("map"),
    blocks: of("blocks"),
    words: of("words"),
    topics: of("topics"),
    lessonWords: of("lessonWords"),
  };
}

/** A value as the fix message holds it. */
const json = (value: unknown) => JSON.stringify(value, null, 2);

/** The word of a lesson word as «Слова» shows it. */
const shownAs = (word: LessonWordAnswer) => wordList([word])[0]!.word;

/**
 * The lesson words that a fix of the whole draft writes again: those named, and those behind a
 * faulty word or topic of «Слова», which the whole answer does not have.
 */
const behindFaults = (
  lessonWords: readonly LessonWordAnswer[],
  broken: ReturnType<typeof faultedItems>,
) =>
  lessonWords.filter(
    (w) =>
      broken.lessonWords.includes(w.word) ||
      broken.words.includes(shownAs(w)) ||
      broken.topics.includes(w.group?.topic ?? ""),
  );

/** What the Tutor gets to fix: only the items of the draft that hold a violation. */
export function brokenParts(
  draft: Draft,
  violations: readonly DigestViolation[],
): Partial<Draft> & { topics?: string[] } {
  const broken = faultedItems(violations);
  const { about, map, blocks, words, lessonWords = [] } = draft;
  const lesson = broken.whole
    ? behindFaults(lessonWords, broken)
    : lessonWords.filter((w) => broken.lessonWords.includes(w.word));
  const ofLesson = lesson.length > 0 && { lessonWords: lesson };
  // «Слова» comes from the lesson words, so the whole answer does not write it.
  if (broken.whole) return { about, map, blocks, ...ofLesson };
  const branches = map.filter((m) => broken.map.includes(m.blockId));
  const faulted = blocks.filter((b) => broken.blocks.includes(b.id));
  const worded = words.filter((w) => broken.words.includes(w.word));
  return {
    ...(broken.about && { about }),
    ...(branches.length > 0 && { map: branches }),
    ...(faulted.length > 0 && { blocks: faulted }),
    ...(worded.length > 0 && { words: worded }),
    ...(broken.topics.length > 0 && { topics: broken.topics }),
    ...ofLesson,
  };
}

/** The section of a fix message that follows the remarks: the broken items of the draft. */
export const fixSection = (draft: Draft, violations: readonly DigestViolation[]) =>
  `Части Конспекта с ошибками:\n\n${json(brokenParts(draft, violations))}`;

/**
 * What a fix answers: the broken items only, or every list when the whole draft is at fault. A topic
 * of words gets a new name.
 */
export type DigestFix = Partial<
  Pick<Draft, "about" | "map" | "blocks" | "words" | "lessonWords">
> & { topics?: { topic: string; name: string }[] };

/**
 * `items` with each one of `named` taken from `answers` by its key. One with no answer stays, and so
 * does every other item.
 */
function replaced<T>(
  items: readonly T[],
  answers: readonly T[] = [],
  key: (item: T) => string,
  named: readonly string[],
): T[] {
  const left = [...answers];
  return items.map((item) => {
    if (!named.includes(key(item))) return item;
    const at = left.findIndex((answer) => key(answer) === key(item));
    return at < 0 ? item : left.splice(at, 1)[0]!;
  });
}

/**
 * `items`, words of «Слова» or lesson words, with the answered translation and note of each faulty
 * word and the new name of each faulty topic. `shown` gives the word as «Слова» has it.
 */
function reworded<T extends Pick<DigestWord, "translation" | "note" | "group">>(
  items: readonly T[],
  shown: (item: T) => string,
  { words = [], topics = [] }: DigestFix,
  broken: ReturnType<typeof faultedItems>,
): T[] {
  const names = new Map(
    topics.filter((t) => t.name && broken.topics.includes(t.topic)).map((t) => [t.topic, t.name]),
  );
  const left = [...words];
  return items.map((item) => {
    const word = shown(item);
    const at = broken.words.includes(word) ? left.findIndex((a) => a.word === word) : -1;
    const answer = at < 0 ? undefined : left.splice(at, 1)[0]!;
    const { group } = item;
    const name = group?.topic && names.get(group.topic);
    if (!answer && !name) return item;
    const next = { ...item };
    if (answer) {
      delete next.note;
      Object.assign(
        next,
        { translation: answer.translation },
        answer.note && { note: answer.note },
      );
    }
    return { ...next, ...(name && { group: { ...group!, topic: name } }) };
  });
}

/**
 * The draft with its broken items taken from the fix, and every other item as it was, letter for
 * letter. A fixed word stays in its group. The main phrases and the known words stay those of the
 * draft. «Слова» follows the lesson words, so a fixed word of it goes into its lesson word too.
 */
export function withFixedParts<D extends Draft>(
  draft: D,
  fix: DigestFix,
  violations: readonly DigestViolation[],
): D {
  const broken = faultedItems(violations);
  const rewritten = broken.whole
    ? behindFaults(draft.lessonWords ?? [], broken).map((w) => w.word)
    : broken.lessonWords;
  const answered =
    draft.lessonWords &&
    replaced(draft.lessonWords, fix.lessonWords, (w) => w.word, rewritten).map((next, i) => {
      const before = draft.lessonWords![i]!;
      if (next === before) return before;
      // Only a whole answer may move a word to another topic.
      const { group, ...word } = next;
      const kept = before.group && ((broken.whole && group) || before.group);
      return { ...word, ...(kept && { group: kept }) };
    });
  const lessonWords = answered && reworded(answered, shownAs, fix, broken);
  const lesson = lessonWords && { lessonWords };
  const words = lessonWords
    ? wordList(lessonWords)
    : reworded(draft.words, (w) => w.word, fix, broken);
  if (broken.whole) {
    const { about = draft.about, map = draft.map, blocks = draft.blocks } = fix;
    return { ...draft, about, map, blocks, words, ...lesson };
  }
  return {
    ...draft,
    ...lesson,
    ...(broken.about && fix.about && { about: fix.about }),
    map: replaced(draft.map, fix.map, (m) => m.blockId, broken.map),
    blocks: replaced(draft.blocks, fix.blocks, (b) => b.id, broken.blocks),
    words,
  };
}

/**
 * A later block with the id of an earlier one gets an id of its own, and a branch of the map that
 * leads to it.
 */
function withOwnIds({ blocks, map }: Pick<Digest, "blocks" | "map">) {
  const taken = new Set([...blocks.map((b) => b.id), ...map.map((m) => m.blockId)]);
  const seen = new Set<string>();
  const branches = [...map];
  const renamed = blocks.map((block) => {
    if (!seen.has(block.id)) {
      seen.add(block.id);
      return block;
    }
    let n = 2;
    while (taken.has(`${block.id}-${n}`)) n++;
    const id = `${block.id}-${n}`;
    taken.add(id);
    // With a branch for each block of the old id, the branch with this title is its own.
    const own = branches.findLastIndex((m) => m.blockId === block.id && m.title === block.title);
    if (own >= 0 && branches.filter((m) => m.blockId === block.id).length > 1)
      branches[own] = { title: block.title, blockId: id };
    else branches.push({ title: block.title, blockId: id });
    return { ...block, id };
  });
  return { blocks: renamed, map: branches };
}

/**
 * The draft without the small faults that code repairs with no model call (ADR 0048). It runs on
 * every whole draft, before the Code Checks: after the writer and after a fix. `isHeardOnly` is that
 * of `heardOnlyExamples`.
 */
export function repairDraft<D extends Draft>(
  draft: D,
  checks: CodeChecks,
  isHeardOnly: (phrase: string) => boolean,
): D {
  // A block id stands for one block, and the map and the blocks match.
  const { blocks, map } = withOwnIds(draft);
  const ids = new Set(blocks.map((b) => b.id));
  const branches = map.filter((m) => ids.has(m.blockId));
  const mapped = new Set(branches.map((m) => m.blockId));
  // A formula stands in one block; a view that needs it keeps it, for the fix.
  const repeated = repeatedFormulas(blocks);
  const max = checks.maxCaptionWords;
  // «Слова» is built from the lesson words, so a long note goes from both.
  const shortNote = <T extends { note?: string }>(word: T): T => {
    if (max === undefined || !word.note || !tooLong(word.note, max)) return word;
    const copy = { ...word };
    delete copy.note;
    return copy;
  };
  return {
    ...draft,
    map: [
      ...branches,
      ...blocks.filter((b) => !mapped.has(b.id)).map((b) => ({ title: b.title, blockId: b.id })),
    ],
    blocks: blocks.map((block, i) => {
      if (!block.view || !repeated[i]!.size) return block;
      const view = filtered(block.view, (f) => !repeated[i]!.has(f));
      return drawnView(view) ? { ...block, view } : block;
    }),
    words: draft.words.map(shortNote),
    ...(draft.lessonWords && {
      lessonWords: draft.lessonWords.map((entry) => {
        const word = shortNote(entry);
        if (!word.example || !isHeardOnly(word.example)) return word;
        const { example: _, ...rest } = word;
        return rest;
      }),
    }),
  };
}

/**
 * A lesson whose instructions ask for no views gets none, and no groups of words, whatever the
 * model answers.
 */
export function withoutViews<D extends Partial<Pick<Digest, "blocks" | "words">>>(digest: D): D {
  return {
    ...digest,
    ...(digest.blocks && {
      blocks: digest.blocks.map(({ id, title, rules, table, examples }) => ({
        id,
        title,
        rules,
        ...(table ? { table } : {}),
        examples: examples.map(unmarked),
      })),
    }),
    ...(digest.words && { words: digest.words.map(ungrouped) }),
  };
}

/**
 * A view that can be drawn, with only the parts of its kind; a table may carry formulas too. None
 * for a wrong view.
 */
export function drawnView(view: RuleView): RuleView | undefined {
  const kind = writtenKind(view);
  if (!kind?.drawn(view)) return undefined;
  const { part } = kind;
  const formulas =
    view.kind === "table" && view.formulas?.length ? { formulas: view.formulas } : {};
  return { kind: view.kind, [part]: view[part], ...formulas };
}

/**
 * Each view that can be drawn keeps only the parts of its kind, and its rule then has no table of
 * its own. A wrong view stays as written, for the fix.
 */
export function trimViews<D extends Partial<Pick<Digest, "blocks">>>(digest: D): D {
  return {
    ...digest,
    ...(digest.blocks && {
      blocks: digest.blocks.map((block) => {
        const { view, table: _, ...rest } = block;
        const drawn = view && drawnView(view);
        return drawn ? { ...rest, view: drawn } : block;
      }),
    }),
  };
}

export const cell = (text: string): TableCell => ({ segments: [{ text, changed: false }] });

/**
 * The forms and examples of a rule, the point of each example marked. With no example, the forms of
 * its view.
 */
export function simpleTable(block: DigestBlock): DigestTable | undefined {
  if (block.examples.length) {
    const points = block.examples.map(pointsOf);
    const withForms = points.some((p) => p.length);
    return {
      columns: [...(withForms ? ["Форма"] : []), "Пример", "Перевод"],
      rows: block.examples.map((example, i) => [
        ...(withForms ? [cell(points[i]!.join(" … "))] : []),
        {
          segments: pointPieces(example.target, points[i]!).map((p) => ({
            text: p.text,
            changed: p.marked,
          })),
        },
        cell(example.translation),
      ]),
    };
  }
  const forms = [
    ...(ruleTable(block)?.rows.flat().map(cellText) ?? [])
      .filter((text) => text && !RUSSIAN.test(text))
      .map((form) => ({ form, caption: undefined })),
    ...viewForms(block.view ? soundView(block.view) : {}),
  ];
  if (!forms.length) return undefined;
  const captioned = forms.some((f) => f.caption);
  return {
    columns: ["Форма", ...(captioned ? ["Подпись"] : [])],
    rows: forms.map(({ form, caption }) => [
      cell(form),
      ...(captioned ? [cell(caption ?? "")] : []),
    ]),
  };
}

/**
 * The Digest without what code drops at the fix limit: a formula that an earlier block has, and a
 * wrong formula of a table.
 */
export function withoutWrongParts(digest: Digest): Digest {
  const repeated = repeatedFormulas(digest.blocks);
  return {
    ...digest,
    blocks: digest.blocks.map((block, i) => {
      if (!block.view) return block;
      const view = filtered(mendedView(block.view), (f) => !repeated[i]!.has(f));
      return { ...block, view };
    }),
  };
}

/**
 * The Digest to save: each view that a Code Check still faults becomes a simple table of the forms
 * and examples of its rule. Code builds it, with no model call.
 */
export function withSimpleViews(digest: Digest, maxCaptionWords: number): Digest {
  return {
    ...digest,
    blocks: digest.blocks.map((block) => {
      if (!viewFaults(block, maxCaptionWords).length) return block;
      const simple = simpleTable(block);
      const { id, title, rules, examples } = block;
      return {
        id,
        title,
        rules,
        examples,
        view: { kind: "simple", ...(simple ? { table: simple } : {}) },
      };
    }),
  };
}

/** The most words of a line of a retelling. */
const MAX_LINE_WORDS = 6;

/** Where a long line is split first: at a dash between spaces or after a punctuation mark. */
const LINE_BREAK = /\s+[—–-]\s+|(?<=[.!?…;:,])\s+/;

/** A text cut between words into lines of at most `MAX_LINE_WORDS` words. */
function betweenWords(text: string): string[] {
  const lines: string[] = [];
  for (const token of text.trim().split(/\s+/)) {
    const longer = lines.length ? `${lines.at(-1)} ${token}` : "";
    if (longer && words(longer).length <= MAX_LINE_WORDS) lines[lines.length - 1] = longer;
    else lines.push(token);
  }
  return lines;
}

/** A text as short lines: a long one is split at punctuation first and between words next. */
function shortLines(text: string): string[] {
  const long = words(text).length > MAX_LINE_WORDS;
  return (long ? text.split(LINE_BREAK) : [text])
    .flatMap(betweenWords)
    .map((line) => line.replace(/[,;:]$/, ""))
    .filter((line) => words(line).length);
}

/**
 * A retelling teaches nothing: it keeps no words, examples or tables. In a
 * lesson with rule views, the text of a block is short lines, its only view, and there are no main
 * phrases. A lesson whose instructions ask for no views keeps its text as the Tutor wrote it.
 */
export function retellingOnly(digest: Digest, views: boolean): Digest {
  return {
    ...digest,
    blocks: digest.blocks.map(({ id, title, rules, view }) => {
      if (!views) return { id, title, rules, examples: [] };
      // The Tutor writes the lines in `rules`; lines it puts in a view are not lost.
      const written = rules.length ? rules : (view?.lines ?? []);
      return {
        id,
        title,
        rules: [],
        view: { kind: "lines", lines: written.flatMap(shortLines) },
        examples: [],
      };
    }),
    words: [],
    ...(views ? { keyPhrases: [] } : {}),
  };
}

/** The text of a cell; its changing part is in *stars*. */
const starred = (cell: TableCell) =>
  cell.segments.map((s) => (s.changed ? `*${s.text}*` : s.text)).join("");

/** A table as text lines. */
export function tableLines(table: DigestTable): string[] {
  return [
    `Таблица: ${table.columns.join(" | ")}`,
    ...table.rows.map((row) => row.map(starred).join(" | ")),
  ];
}

/** The view of a rule as text lines, each under the name of its kind. */
function viewLines(block: Pick<DigestBlock, "view" | "table">): string[] {
  const table = ruleTable(block);
  const view: Partial<RuleView> = block.view ?? {};
  const { formulas = [], fork, picture = [], scale = [] } = view;
  return [
    ...(table ? tableLines(table) : []),
    ...formulas.map((f) => `Формула: ${formulaText(f)}`),
    ...(fork
      ? [
          `Развилка: ${fork.question}`,
          ...fork.branches.map((b) => `${b.label}: ${b.form} — ${b.example}`),
        ]
      : []),
    ...picture.map((m) => `Схема, ${PICTURE_PLACES[m.place]}: ${m.form} — ${m.caption}`),
    ...(scale.length ? [`Шкала: ${scale.map((s) => `${s.form} — ${s.caption}`).join(" | ")}`] : []),
  ];
}

/** The view and the table of a Textbook sheet as text lines: a sheet may have both. */
export const sheetLines = ({ view, table }: Pick<DigestBlock, "view" | "table">) => [
  ...(view ? viewLines({ view }) : []),
  ...(table ? tableLines(table) : []),
];

/** The exceptions of a Textbook sheet as text lines; none when the rule has none. */
export const exceptionLines = (exceptions: readonly string[] = []) =>
  exceptions.length ? ["Исключения:", ...exceptions.map((x) => `- ${x}`)] : [];

/** The Digest as plain text with the Learner's section names; blocks are named by title. */
export function digestText(digest: Digest): string {
  const lines: string[] = ["# О чём материал", "", digest.about, "", "# Карта материала", ""];
  for (const item of digest.map) lines.push(`- ${item.title}`);
  for (const block of digest.blocks) {
    lines.push("", `## Блок «${block.title}»`, "", ...block.rules.flatMap((r) => [r, ""]));
    for (const line of block.view?.lines ?? []) lines.push(`- ${line}`);
    const view = viewLines(block);
    if (view.length) lines.push(...view, "");
    for (const example of block.examples)
      lines.push(`- ${example.target} — ${example.translation}`);
  }
  lines.push("", "# Слова", "");
  const wordLine = (w: DigestWord) =>
    `- ${w.word} — ${w.translation}${w.note ? ` (${w.note})` : ""}`;
  const groups = wordGroups(digest.words);
  if (groups.length === 0) lines.push(...digest.words.map(wordLine));
  for (const group of groups) lines.push("", `## ${group.title}`, "", ...group.words.map(wordLine));
  return lines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
