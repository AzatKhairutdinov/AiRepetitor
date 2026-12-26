// The Digest of a Material («Карта материала»): its JSON Schema for the model, reading the
// model's answer, the Code Checks (content/checks.yaml), what code drops or turns into a simple
// table when a rule view stays wrong, the short lines of a retelling and the plain text the
// Methodologist reads. The shape comes from the TypeSpec model `Digest`; nothing here restates it.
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
import { sameSides, usedAsCorrect } from "./pairs.ts";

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
const pointsOf = (example: DigestExample) =>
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
  correction: {
    part: "corrections",
    needs: "пары «было → надо»",
    drawn: (v) => !!v.corrections?.length,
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

/** The pairs «было → надо» of a correction view. */
const viewPairs = ({ view }: DigestBlock) =>
  view?.kind === "correction" ? (view.corrections ?? []) : [];

const sameSidesFault = (place: string, wrong: string) =>
  `${place} в паре «было → надо» обе части одинаковые: «${wrong}». Напишите настоящую ошибку или уберите пару.`;

/** A view with only the formulas and pairs that pass; an emptied list goes too. */
function filtered(
  view: RuleView,
  formula: (f: RuleFormula) => boolean,
  pair: (c: NonNullable<RuleView["corrections"]>[number]) => boolean,
): RuleView {
  const out = { ...view };
  if (view.formulas) out.formulas = view.formulas.filter(formula);
  if (view.corrections) out.corrections = view.corrections.filter(pair);
  if (!out.formulas?.length) delete out.formulas;
  if (!out.corrections?.length) delete out.corrections;
  return out;
}

/** A view without its wrong formulas and without its pairs with two equal sides. */
export const soundView = (view: RuleView) =>
  filtered(view, builtFromParts, (c) => !sameSides(c.wrong, cellText(c.right)));

/**
 * A view as code mends it at the fix limit: a table loses its wrong formulas and a correction view
 * its wrong pairs. A formula view stays as written and becomes a simple table.
 */
export const mendedView = (view: RuleView) => (view.kind === "formula" ? view : soundView(view));

/** Every short text of a view, which the page shows as a caption. */
export const viewCaptions = ({ table, formulas, fork, picture, scale, corrections }: RuleView) => [
  ...(table ? [...table.columns, ...table.rows.flat().map(cellText)] : []),
  ...(formulas ?? []).flatMap((f) => [...f.parts.map((p) => p.text), f.result ?? ""]),
  ...(fork ? [fork.question, ...fork.branches.flatMap((b) => [b.label, b.form])] : []),
  ...[...(picture ?? []), ...(scale ?? [])].flatMap((m) => [m.form, m.caption]),
  ...(corrections ?? []).flatMap((c) => [c.wrong, cellText(c.right)]),
];

/** The right forms of a view outside its table, each with its Russian caption if it has one. */
export function viewForms({ formulas, fork, picture, scale, corrections }: Partial<RuleView>): {
  form: string;
  caption?: string;
}[] {
  return [
    ...(formulas ?? []).map((f) => ({ form: formulaText(f) })),
    ...(fork?.branches ?? []).map((b) => ({ form: b.form, caption: b.label })),
    ...[...(picture ?? []), ...(scale ?? [])].map(({ form, caption }) => ({ form, caption })),
    ...(corrections ?? []).map((c) => ({ form: cellText(c.right) })),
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
    ...viewPairs(block)
      .filter((c) => sameSides(c.wrong, cellText(c.right)))
      .map((c) => sameSidesFault(place, c.wrong)),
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
 * The part of the writer's answer that holds a violation, which a fix writes again: `about`, the map,
 * «Частые ошибки», the words, a block by its id or the lesson words.
 */
type DigestPart = "about" | "map" | "mistakes" | "words" | "lessonWords" | `blocks.${string}`;

/** A draft as a fix takes it: a Digest, from the writer with the lesson words. */
type Draft = Digest & { lessonWords?: LessonWordAnswer[] };

export interface DigestViolation {
  /** In Russian, for the Tutor to fix. */
  message: string;
  /** None when no one part holds it, as with the length of the whole Digest. */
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
    ...inPart("words", [
      ...digest.words
        .filter((w) => w.note && tooLong(w.note, max))
        .map((w) => `Пояснение к слову «${w.word}» длиннее ${max} слов. Сократите подпись.`),
      ...wordTopics(digest.words)
        .filter((topic) => tooLong(topic, max))
        .map((topic) => `Название темы слов «${topic}» длиннее ${max} слов. Сократите подпись.`),
    ]),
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

/** The texts that show a phrase as correct: the written files, the examples and the tables. */
const correctTexts = (digest: Digest, written: readonly string[]) => [
  ...written,
  ...digest.blocks.flatMap((block) => [
    ...block.examples.map((e) => e.target),
    ...(ruleTable(block)?.rows.flat().map(cellText) ?? []),
  ]),
];

/** The pairs that teach no mistake: two equal sides, or a «wrong» side that is correct. */
function pairViolations(digest: Digest, written: readonly string[]): DigestViolation[] {
  const texts = correctTexts(digest, written);
  const used = (place: string, wrong: string, right: string) =>
    usedAsCorrect(wrong, right, texts)
      ? [
          `${place} ошибка «${wrong}» стоит в уроке как верная фраза. Напишите настоящую ошибку или уберите пару.`,
        ]
      : [];
  return [
    ...inPart(
      "mistakes",
      digest.mistakes.flatMap(({ wrong, right }) =>
        sameSides(wrong, right)
          ? [sameSidesFault("В «Частых ошибках»", wrong)]
          : used("В «Частых ошибках»", wrong, right),
      ),
    ),
    // Two equal sides of a correction view are among the faults of the view (viewFaults).
    ...digest.blocks.flatMap((block) =>
      inPart(
        `blocks.${block.id}`,
        viewPairs(block).flatMap((c) =>
          used(`В блоке «${block.title}»`, c.wrong, cellText(c.right)),
        ),
      ),
    ),
  ];
}

/**
 * The text fields of each part, in reading order. The main phrases and the marked parts repeat words
 * of other fields: they are not counted and not checked again. The words of one topic repeat its
 * heading, which counts once.
 */
function partTexts(digest: Digest): { part: DigestPart; texts: TextField[] }[] {
  const of = (part: Partial<Digest>) => digestShape.texts(part as Digest);
  return [
    { part: "about", texts: of({ about: digest.about }) },
    { part: "map", texts: of({ map: digest.map }) },
    ...digest.blocks.map((b) => ({
      part: `blocks.${b.id}` as const,
      texts: of({ blocks: [{ ...b, examples: b.examples.map(unmarked) }] }),
    })),
    { part: "mistakes", texts: of({ mistakes: digest.mistakes }) },
    {
      part: "words",
      texts: [
        ...of({ words: digest.words.map(ungrouped) }),
        ...wordTopics(digest.words).map((text) => ({ text, target: false })),
      ],
    },
  ];
}

/**
 * Code Check violations, each with the part that holds it; empty when the Digest passes. `written`
 * holds the texts of the written files of the Material: those of audio and video are not among them.
 */
export function runCodeChecks(
  digest: Digest,
  checks: CodeChecks,
  written: readonly string[] = [],
): DigestViolation[] {
  const violations: DigestViolation[] = [];

  // (1) Every branch of the map leads to a block, every block is on the map.
  const blockIds = new Set(digest.blocks.map((b) => b.id));
  const mapped = new Set(digest.map.map((m) => m.blockId));
  for (const item of digest.map)
    if (!blockIds.has(item.blockId))
      violations.push({
        message: `Ветка карты «${item.title}» ведёт к блоку ${item.blockId}, которого нет.`,
        part: "map",
      });
  for (const block of digest.blocks)
    if (!mapped.has(block.id))
      violations.push({ message: `Блока «${block.title}» нет на карте материала.`, part: "map" });
  if (blockIds.size !== digest.blocks.length)
    violations.push({ message: "У блоков повторяется id: у каждого блока свой id." });

  const texts = partTexts(digest);
  // (2) Length of the whole Digest. A branch of a fork repeats an example, which counts once.
  const repeated = digest.blocks.flatMap(branchExamples).join(" ");
  const total = texts
    .flatMap((p) => p.texts)
    .reduce((sum, t) => sum + words(t.text).length, -words(repeated).length);
  if (total > checks.maxWords)
    violations.push({
      message: `Конспект длиннее ${checks.maxWords} слов (${total}). Сократите: оставьте главное.`,
    });

  // (3) Plain Russian, in Russian fields only.
  for (const { part, texts: fields } of texts)
    violations.push(...inPart(part, plainRussianViolations(fields, checks)));
  // (4) Rule views, when the instructions of the lesson ask for them.
  if (checks.maxCaptionWords !== undefined)
    violations.push(...viewViolations(digest, checks.maxCaptionWords));
  // (5) A formula stands in one block, and a pair «было → надо» shows a real mistake.
  repeatedFormulas(digest.blocks).forEach((repeated, i) => {
    const block = digest.blocks[i]!;
    for (const [formula, earlier] of repeated)
      violations.push({
        message: `В блоке «${block.title}» формула «${formulaText(formula)}» уже есть в блоке «${earlier.title}». Уберите её или напишите другую.`,
        part: `blocks.${block.id}`,
      });
  });
  violations.push(...pairViolations(digest, written));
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
  inPart(
    "lessonWords",
    lessonWords.flatMap(({ word, example }) =>
      example && isHeardOnly(example)
        ? [
            `В словах урока пример слова «${word}» есть только в записи урока: «${example}». Напишите своё новое короткое предложение или возьмите фразу из письменного файла.`,
          ]
        : [],
    ),
  );

/** The parts a fix writes again; `whole` when a violation has no one part. */
function faultedParts(violations: readonly DigestViolation[]) {
  return {
    whole: violations.some((v) => !v.part),
    parts: new Set<string>(violations.flatMap((v) => v.part ?? [])),
  };
}

/** A value as the fix message holds it. */
const json = (value: unknown) => JSON.stringify(value, null, 2);

/** What the Tutor gets to fix: only the parts of the draft that hold a violation. */
export function brokenParts(draft: Draft, violations: readonly DigestViolation[]): Partial<Draft> {
  const { about, map, blocks, mistakes, words, lessonWords } = draft;
  const { whole, parts } = faultedParts(violations);
  const lesson = parts.has("lessonWords") && { lessonWords };
  if (whole) return { about, map, blocks, mistakes, words, ...lesson };
  const broken = blocks.filter((b) => parts.has(`blocks.${b.id}`));
  return {
    ...(parts.has("about") && { about }),
    ...(parts.has("map") && { map }),
    ...(broken.length > 0 && { blocks: broken }),
    ...(parts.has("mistakes") && { mistakes }),
    ...(parts.has("words") && { words }),
    ...lesson,
  };
}

/**
 * The sections of a fix message that follow the remarks: the broken parts and, for a broken map, the
 * id and title of every block. The fix call does not hold the draft, so without them the Tutor
 * cannot name a block on the map.
 */
export function fixSections(draft: Draft, violations: readonly DigestViolation[]): string[] {
  const { whole, parts } = faultedParts(violations);
  const sections = [`Части Конспекта с ошибками:\n\n${json(brokenParts(draft, violations))}`];
  // A whole draft holds its blocks already.
  if (whole || !parts.has("map")) return sections;
  const blocks = draft.blocks.map(({ id, title }) => ({ id, title }));
  return [...sections, `Все блоки Конспекта, только для карты:\n\n${json(blocks)}`];
}

/**
 * The draft with its broken parts taken from the fix, and every other part as it was. A block is
 * found by its id and a lesson word by its text; one the fix does not answer stays. The main phrases
 * stay those of the draft.
 */
export function withFixedParts<D extends Draft>(
  draft: D,
  fix: D,
  violations: readonly DigestViolation[],
): D {
  const { whole, parts } = faultedParts(violations);
  const rewritten = new Map(
    parts.has("lessonWords") ? fix.lessonWords?.map((w) => [w.word, w]) : [],
  );
  const lesson = draft.lessonWords && {
    lessonWords: draft.lessonWords.map((w) => rewritten.get(w.word) ?? w),
  };
  if (whole) return { ...fix, keyPhrases: draft.keyPhrases, ...lesson };
  const fixed = new Map(fix.blocks.map((b) => [b.id, b]));
  return {
    ...draft,
    ...lesson,
    ...(parts.has("about") && fix.about !== "" && { about: fix.about }),
    ...(parts.has("map") && fix.map.length > 0 && { map: fix.map }),
    ...(parts.has("mistakes") && { mistakes: fix.mistakes }),
    ...(parts.has("words") && fix.words.length > 0 && { words: fix.words }),
    blocks: draft.blocks.map((b) => (parts.has(`blocks.${b.id}`) && fixed.get(b.id)) || b),
  };
}

/**
 * A lesson whose instructions ask for no views gets none, and no groups of words, whatever the
 * model answers.
 */
export function withoutViews(digest: Digest): Digest {
  return {
    ...digest,
    blocks: digest.blocks.map(({ id, title, rules, table, examples }) => ({
      id,
      title,
      rules,
      ...(table ? { table } : {}),
      examples: examples.map(unmarked),
    })),
    words: digest.words.map(ungrouped),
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
export function trimViews(digest: Digest): Digest {
  return {
    ...digest,
    blocks: digest.blocks.map((block) => {
      const { view, table: _, ...rest } = block;
      const drawn = view && drawnView(view);
      return drawn ? { ...rest, view: drawn } : block;
    }),
  };
}

const cell = (text: string): TableCell => ({ segments: [{ text, changed: false }] });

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
 * The Digest without what code drops at the fix limit: a pair that teaches no mistake, a formula
 * that an earlier block has, and a wrong formula of a table. `written` is as in `runCodeChecks`.
 */
export function withoutWrongParts(digest: Digest, written: readonly string[]): Digest {
  const texts = correctTexts(digest, written);
  const teaches = (wrong: string, right: string) =>
    !sameSides(wrong, right) && !usedAsCorrect(wrong, right, texts);
  const repeated = repeatedFormulas(digest.blocks);
  return {
    ...digest,
    mistakes: digest.mistakes.filter((m) => teaches(m.wrong, m.right)),
    blocks: digest.blocks.map((block, i) => {
      if (!block.view) return block;
      const view = filtered(
        mendedView(block.view),
        (f) => !repeated[i]!.has(f),
        (c) => teaches(c.wrong, cellText(c.right)),
      );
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

const isListed = (wrong: string, listed: readonly string[]) =>
  listed.some((other) => sameSides(wrong, other));

/**
 * The view of a rule without the pairs whose «wrong» side is correct language. A correction view
 * with no pair left becomes a simple table of its rule.
 */
export function viewWithoutPairs(
  block: DigestBlock,
  correct: readonly string[],
): RuleView | undefined {
  const { view } = block;
  if (!view?.corrections?.some((c) => isListed(c.wrong, correct))) return view;
  const left = filtered(
    view,
    () => true,
    (c) => !isListed(c.wrong, correct),
  );
  if (left.corrections) return left;
  const table = simpleTable(block);
  return { kind: "simple", ...(table && { table }) };
}

/** The Digest without the pairs, of «Частые ошибки» and of correction views, that are correct. */
export const digestWithoutPairs = (digest: Digest, correct: readonly string[]): Digest => ({
  ...digest,
  mistakes: digest.mistakes.filter((m) => !isListed(m.wrong, correct)),
  blocks: digest.blocks.map((block) => {
    const view = viewWithoutPairs(block, correct);
    return view ? { ...block, view } : block;
  }),
});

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
 * A retelling teaches nothing: it keeps no words, typical mistakes, examples or tables. In a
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
    mistakes: [],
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
  const { formulas = [], fork, picture = [], scale = [], corrections = [] } = view;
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
    ...corrections.map((c) => `Было → надо: ${c.wrong} → ${starred(c.right)}`),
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
  lines.push("", "# Частые ошибки", "");
  for (const m of digest.mistakes)
    lines.push(`- ${m.wrong} → ${m.right}${m.note ? ` (${m.note})` : ""}`);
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
