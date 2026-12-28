// The Code Checks of formulas (ADR 0041), what code drops at the fix limit, what «a text quotes a
// wrong phrase» means for a saved lesson (ADR 0046), and the narrow fix and the code repairs of a
// draft (ADR 0048).
import { describe, expect, it } from "vitest";
import type {
  Digest,
  DigestBlock,
  NormCheckAnswer,
  RuleView,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { embeddedPlaybook } from "../playbook/index.ts";
import { answerShape, fixShape } from "./answer.ts";
import {
  type DigestViolation,
  brokenParts,
  fixSection,
  heardOnlyExamples,
  repairDraft,
  runCodeChecks,
  violationTexts,
  withFixedParts,
  withSimpleViews,
  withoutWrongParts,
  wordList,
} from "./digest.ts";
import { faultyDraft, narrowAnswer, soundDraft } from "./draft.testing.ts";
import { builtFromParts } from "./formula.ts";
import { withNormFixes } from "./norm.ts";
import { sameSides, usedAsCorrect } from "./pairs.ts";

const checks = embeddedPlaybook().checks;

const formula = (result: string | undefined, ...parts: string[]) => ({
  parts: parts.map((text) => ({ text, changed: false })),
  ...(result && { result }),
});
const cell = (text: string) => ({ segments: [{ text, changed: false }] });

const cinema = { target: "Voy al cine.", translation: "Я иду в кино.", marked: ["al"] };
const contraction = formula("al", "a", "el");
const paso = formula("paso", "yo", "paso");

const table = { columns: ["Форма"], rows: [[cell("voy al")]] };
const tableView = (...formulas: ReturnType<typeof formula>[]): RuleView => ({
  kind: "table",
  table,
  formulas,
});
const formulaView = (...formulas: ReturnType<typeof formula>[]): RuleView => ({
  kind: "formula",
  formulas,
});

const block = (id: string, title: string, view: RuleView): DigestBlock => ({
  id,
  title,
  rules: ["Так говорят о месте."],
  view,
  examples: [cinema],
});
const first = (view: RuleView) => block("b1", "Первое правило", view);
const second = (view: RuleView) => block("b2", "Второе правило", view);

const digest = (blocks: DigestBlock[]): Digest => ({
  about: "Как говорить о планах.",
  map: blocks.map((b) => ({ title: b.title, blockId: b.id })),
  blocks,
  words: [],
});

describe("«Слова» of «Конспект»", () => {
  it("shows each lesson word with its article, and no preposition", () => {
    const words = [
      { word: "mesa", article: "la", translation: "стол", example: "La mesa es grande." },
      { word: "amico", article: "l'", translation: "друг", note: "мужской род" },
      { word: "soñar", preposition: "con", translation: "мечтать", group: { verb: true } },
    ];
    expect(wordList(words)).toEqual([
      { word: "la mesa", translation: "стол" },
      { word: "l'amico", translation: "друг", note: "мужской род" },
      { word: "soñar", translation: "мечтать", group: { verb: true } },
    ]);
  });
});

describe("a formula", () => {
  it.each([
    ["al", ["a", "el"]],
    ["del", ["de", "el"]],
    ["-ado", ["-ar"]],
    ["hablado", ["habl-", "-ado"]],
    ["hablé", ["habl", "é"]],
    ["me gusta la casa", ["местоимение", "gusta", "существительное"]],
    ["voy a comer", ["ir", "a", "инфинитив"]],
    ["he", ["haber", "форма „я“"]],
    ["voy", ["ir", "форма „я“"]],
    ["amo", ["amar", "-o"]],
    ["leo", ["leer", "-o"]],
    ["行きます", ["行く", "ます"]],
    ["食べます", ["食べる", "ます"]],
    ["가요", ["가다", "-요"]],
    ["está en la mesa", ["está / están", "en"]],
    [undefined, ["yo", "paso"]],
  ])("is built from its parts: %s ← %j", (result, parts) => {
    expect(builtFromParts(formula(result, ...parts))).toBe(true);
  });

  it.each([
    ["paso", ["yo", "paso"]],
    ["tengo", ["глагол", "форма „я“"]],
    ["estoy", ["hay", "un"]],
    ["です", ["は", "です"]],
  ])("is not built from its parts: %s ← %j", (result, parts) => {
    expect(builtFromParts(formula(result, ...parts))).toBe(false);
  });
});

describe("a saved pair of a wrong phrase and a right one", () => {
  it.each([
    ["No me gustáis", "No me gustáis"],
    ["No me gustáis", " No  me *gustáis*. "],
  ])("has two equal sides: %s → %s", (wrong, right) => {
    expect(sameSides(wrong, right)).toBe(true);
  });

  it.each([
    ["esta", "está"],
    ["madrid", "Madrid"],
    ["porque", "por que"],
  ])("has two sides that differ: %s → %s", (wrong, right) => {
    expect(sameSides(wrong, right)).toBe(false);
  });

  const many = ["Hay muchos libros", "Hay unos libros"] as const;

  it.each([
    ["no text", []],
    ["only the right side", ["Hay unos libros en la mesa."]],
  ])("finds no use of the wrong side when there is %s", (_, texts) => {
    expect(usedAsCorrect(...many, texts)).toBe(false);
  });

  it("is false when a text uses the wrong side", () => {
    expect(usedAsCorrect(...many, ["Hay muchos libros en la mesa."])).toBe(true);
  });

  it("does not count the wrong side inside the right side", () => {
    expect(usedAsCorrect("me gusta", "no me gusta", ["No me gusta el té."])).toBe(false);
    expect(usedAsCorrect("me gusta", "no me gusta", ["Me gusta. No me gusta."])).toBe(true);
  });
});

describe("runCodeChecks: formulas", () => {
  const check = (blocks: DigestBlock[]) => violationTexts(runCodeChecks(digest(blocks), checks));

  it("passes sound formulas", () => {
    expect(check([first(tableView(contraction))])).toEqual([]);
  });

  it("refuses a formula that does not come from its parts", () => {
    expect(check([first(formulaView(paso))])).toEqual([
      expect.stringContaining("формула «yo + paso → paso» не собирается"),
    ]);
  });

  it("refuses a formula of an earlier block in the later one only", () => {
    const again = formula("Al", "A", "el");
    expect(check([first(formulaView(contraction)), second(tableView(again))])).toEqual([
      expect.stringMatching(/^В блоке «Второе правило» формула .* уже есть в блоке «Первое/),
    ]);
  });
});

describe("the Digest at the fix limit", () => {
  const save = (of: Digest) => withSimpleViews(withoutWrongParts(of), 6);

  it("removes only the wrong formula of a table view", () => {
    const saved = save(digest([first(tableView(contraction, paso))]));
    expect(saved.blocks[0]?.view).toEqual(tableView(contraction));
  });

  it("removes the later copy of a formula", () => {
    const other = formula("del", "de", "el");
    const saved = save(
      digest([first(formulaView(contraction)), second(formulaView(contraction, other))]),
    );
    expect(saved.blocks.map((b) => b.view)).toEqual([formulaView(contraction), formulaView(other)]);
  });

  it("shows a wrong formula view as a simple table", () => {
    const saved = save(digest([first(formulaView(contraction, paso))]));
    expect(saved.blocks[0]?.view).toMatchObject({
      kind: "simple",
      table: { columns: ["Форма", "Пример", "Перевод"] },
    });
  });
});

describe("the fix of a Digest", () => {
  const draft = digest([first(tableView(contraction)), second(formulaView(paso))]);
  const inPart = (...parts: DigestViolation["part"][]) =>
    parts.map((part) => ({ message: "Плохо.", ...(part && { part }) }));
  const renamed = (id: string) => block(id, "Новое правило", tableView(contraction));
  const fix: Digest = {
    about: "Новое.",
    map: [{ title: "Другая ветка", blockId: "b1" }],
    blocks: [renamed("b1"), renamed("b2")],
    words: [],
  };

  it("names the item of each violation", () => {
    const map = [...draft.map, { title: "Данная ветка", blockId: "b3" }];
    const words = [
      {
        word: "ayer",
        translation: "вчера",
        note: "так говорят только о дне перед этим днём",
        group: { verb: false, topic: "Все слова о том когда это было" },
      },
    ];
    const violations = runCodeChecks({ ...draft, map, words }, checks);
    expect(new Set(violations.map((v) => v.part))).toEqual(
      new Set(["map.b3", "blocks.b2", "words.ayer", "topics.Все слова о том когда это было"]),
    );
    expect(violationTexts(violations)).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^Ветка карты «Данная ветка»\. Запретное слово «данная»/),
        expect.stringContaining("Пояснение к слову «ayer»"),
        expect.stringContaining("Название темы слов «Все слова о том когда это было»"),
        expect.stringContaining("В блоке «Второе правило» формула"),
      ]),
    );
  });

  it("asks only for the broken parts, or for all when a violation has no one part", () => {
    expect(brokenParts(draft, inPart("blocks.b2"))).toEqual({ blocks: [draft.blocks[1]] });
    const { about, map, blocks } = draft;
    expect(brokenParts(draft, inPart("map.b1", undefined))).toEqual({ about, map, blocks });
  });

  it("sends only the broken items to the Tutor", () => {
    const section = fixSection(draft, inPart("map.b2", "topics.Дом"));
    expect(JSON.parse(section.slice(section.indexOf("\n\n")))).toEqual({
      map: [draft.map[1]],
      topics: ["Дом"],
    });
  });

  it("takes only the broken parts from the fix", () => {
    expect(withFixedParts(draft, fix, inPart("blocks.b2"))).toEqual({
      ...draft,
      blocks: [draft.blocks[0], fix.blocks[1]],
    });
    expect(withFixedParts(draft, fix, inPart("about", "map.b1"))).toEqual({
      ...draft,
      about: fix.about,
      map: [fix.map[0], draft.map[1]],
    });
    expect(withFixedParts(draft, fix, inPart(undefined))).toEqual(fix);
  });

  it("keeps a broken part that the fix does not answer", () => {
    const silent = { ...fix, about: "", map: [], blocks: [] };
    const worded = { ...draft, words: [{ word: "ayer", translation: "вчера" }] };
    const parts = inPart("about", "map.b1", "blocks.b2", "words.ayer");
    expect(withFixedParts(worded, silent, parts)).toEqual(worded);
  });

  it("keeps a fixed word in its group and renames a broken topic", () => {
    const word = (word: string, translation: string, topic: string) => ({
      word,
      translation,
      group: { verb: false, topic },
    });
    const worded = { ...draft, words: [word("ayer", "-", "Дни"), word("hoy", "сегодня", "Дни")] };
    const answer = {
      words: [{ word: "ayer", translation: "вчера" }],
      topics: [{ topic: "Дни", name: "Когда" }],
    };
    const parts = inPart("words.ayer", "topics.Дни");
    expect(withFixedParts(worded, answer, parts)).toEqual({
      ...draft,
      words: [word("ayer", "вчера", "Когда"), word("hoy", "сегодня", "Когда")],
    });
  });

  it("writes a fixed word and topic of «Слова» into its lesson word", () => {
    const group = { verb: false, topic: "Дни" };
    const lessonWords = [
      { word: "ayer", translation: "-", note: "давно", group },
      { word: "tarde", article: "la", translation: "вечер", group },
    ];
    const listed = { ...draft, lessonWords, words: wordList(lessonWords) };
    const answer = {
      words: [{ word: "ayer", translation: "вчера" }],
      topics: [{ topic: "Дни", name: "Когда" }],
    };
    const when = { verb: false, topic: "Когда" };
    const fixed = [
      { word: "ayer", translation: "вчера", group: when },
      { word: "tarde", article: "la", translation: "вечер", group: when },
    ];
    const parts = inPart("words.ayer", "topics.Дни");
    expect(withFixedParts(listed, answer, parts)).toEqual({
      ...draft,
      lessonWords: fixed,
      words: wordList(fixed),
    });
  });

  const lessonWord = (word: string, example: string) => ({ word, translation: "—", example });
  const lesson = {
    ...draft,
    lessonWords: [lessonWord("ir", "Voy al cine."), lessonWord("pan", "Compro pan.")],
  };
  const answered = { ...fix, lessonWords: [lessonWord("pan", "El pan es rico.")] };

  it("writes again the lesson word of a faulty word when the whole draft is at fault", () => {
    const mesa = { word: "mesa", article: "la", translation: "данный стол" };
    const lessonWords = [mesa, lessonWord("pan", "Compro pan.")];
    const listed = { ...draft, lessonWords, words: wordList(lessonWords) };
    const parts = inPart("words.la mesa", undefined);
    expect(brokenParts(listed, parts)).toHaveProperty("lessonWords", [mesa]);

    const right = { ...mesa, translation: "стол" };
    const answer = { ...fix, lessonWords: [right] };
    expect(withFixedParts(listed, answer, parts).words).toEqual(wordList([right, lessonWords[1]!]));
  });

  it("faults the lesson words whose example is heard only", () => {
    const heard = (phrase: string) => phrase === "Compro pan.";
    expect(heardOnlyExamples(lesson.lessonWords, heard)).toEqual([
      { message: expect.stringContaining("«pan»"), part: "lessonWords.pan" },
    ]);
    expect(heardOnlyExamples(lesson.lessonWords, () => false)).toEqual([]);
  });

  it("fixes the lesson words by their text, and only when they hold a violation", () => {
    const parts = inPart("lessonWords.pan");
    expect(brokenParts(lesson, parts)).toEqual({ lessonWords: [lesson.lessonWords[1]] });
    expect(withFixedParts(lesson, answered, parts)).toEqual({
      ...lesson,
      lessonWords: [lesson.lessonWords[0], answered.lessonWords[0]],
      // «Слова» shows the same words as the lesson words.
      words: [
        { word: "ir", translation: "—" },
        { word: "pan", translation: "—" },
      ],
    });
    expect(brokenParts(lesson, inPart(undefined))).not.toHaveProperty("lessonWords");
    expect(withFixedParts(lesson, answered, inPart(undefined)).lessonWords).toEqual(
      lesson.lessonWords,
    );
  });
});

describe("a Digest over the word limit", () => {
  const long = (id: string, sentences: number) => ({
    ...block(id, `Правило ${id}`, tableView(contraction)),
    rules: Array<string>(sentences).fill("Так говорят о месте."),
  });
  const of = digest([long("b1", 1), long("b2", 30), long("b3", 20), long("b4", 1)]);
  const lengthOf = (maxWords: number) =>
    runCodeChecks(of, { ...checks, maxWords }).filter((v) => v.message.startsWith("Конспект"));
  const total = Number(/\((\d+)\)/.exec(lengthOf(0)[0]!.message)![1]);

  it("names its longest blocks, until they hold twice the extra words", () => {
    const one = lengthOf(total - 40);
    expect(one.map((v) => v.part)).toEqual(["blocks.b2"]);
    expect(one[0]!.message).toContain("Сколько слов убрать самое меньшее: «Правило b2» — 40.");

    const two = lengthOf(total - 80);
    expect(two.map((v) => v.part)).toEqual(["blocks.b2", "blocks.b3"]);
    // One message for all of them, so the length stays one fault.
    expect(violationTexts(two)).toHaveLength(1);
    const cuts = [...two[0]!.message.matchAll(/» — (\d+)/g)].map((m) => Number(m[1]));
    expect(cuts).toHaveLength(2);
    expect(cuts[0]! + cuts[1]!).toBeGreaterThanOrEqual(80);
  });

  it("faults the whole Digest when the blocks hold too little", () => {
    expect(lengthOf(1)).toEqual([
      { message: `Конспект длиннее 1 слов (${total}). Сократите: оставьте главное.` },
    ]);
  });
});

describe("the faults that code repairs", () => {
  const repair = <D extends Digest>(of: D) =>
    repairDraft(of, checks, (phrase) => phrase === "Compro pan.");
  const sound = digest([first(tableView(contraction))]);

  it("leaves a sound draft as it is", () => {
    expect(repair(soundDraft)).toEqual(soundDraft);
  });

  it("removes a lesson word example that only the recording has", () => {
    const lessonWords = [
      { word: "ir", translation: "идти", example: "Voy al cine." },
      { word: "pan", translation: "хлеб", example: "Compro pan." },
    ];
    expect(repair({ ...sound, lessonWords }).lessonWords).toEqual([
      lessonWords[0],
      { word: "pan", translation: "хлеб" },
    ]);
  });

  it("removes a word note over the caption limit, and keeps a short one", () => {
    const words = [
      { word: "ayer", translation: "вчера", note: "о прошлом дне" },
      { word: "hoy", translation: "сегодня", note: "так говорят только об этом самом дне" },
    ];
    const short = [words[0], { word: "hoy", translation: "сегодня" }];
    const repaired = repair({ ...sound, words, lessonWords: words });
    expect(repaired.words).toEqual(short);
    // «Слова» is built from the lesson words, so the note goes from them too.
    expect(repaired.lessonWords).toEqual(short);
  });

  it("removes a branch to a missing block and adds one for a block not on the map", () => {
    const two = digest([
      first(tableView(contraction)),
      second(tableView(formula("del", "de", "el"))),
    ]);
    const map = [two.map[0]!, { title: "Третье правило", blockId: "b3" }];
    expect(repair({ ...two, map })).toEqual(two);
  });

  it.each([
    ["a branch for each block", ["Первое правило", "Второе правило"]],
    ["one branch for both", ["Первое правило"]],
  ])("gives a repeated block id a new id and its own branch, with %s", (_, titles) => {
    const view = tableView(contraction);
    const blocks = [
      block("b1", "Первое правило", view),
      block("b1", "Второе правило", tableView(formula("del", "de", "el"))),
    ];
    const map = titles.map((title) => ({ title, blockId: "b1" }));
    const repaired = repair({ ...sound, blocks, map });
    expect(repaired.blocks.map((b) => b.id)).toEqual(["b1", "b1-2"]);
    expect(repaired.map).toEqual([
      { title: "Первое правило", blockId: "b1" },
      { title: "Второе правило", blockId: "b1-2" },
    ]);
    expect(runCodeChecks(repaired, checks)).toEqual([]);
  });

  it("removes a formula of an earlier block when the view can still be drawn", () => {
    const other = formula("del", "de", "el");
    const table = digest([first(formulaView(contraction)), second(tableView(contraction))]);
    expect(repair(table).blocks[1]!.view).toEqual({ kind: "table", table: tableView().table });
    const two = digest([first(tableView(contraction)), second(formulaView(contraction, other))]);
    expect(repair(two).blocks[1]!.view).toEqual(formulaView(other));
    // A formula view with no other formula stays, for the fix.
    const only = digest([first(tableView(contraction)), second(formulaView(contraction))]);
    expect(repair(only)).toEqual(only);
  });
});

describe("the narrow fix of a draft of real size", () => {
  const violations = runCodeChecks(faultyDraft, checks);
  const shape = fixShape(violations)!;
  const reads = (answer: unknown) => shape.read(JSON.stringify(answer)).ok;

  it("names each faulty item with its reason", () => {
    expect(new Set(violations.map((v) => v.part))).toEqual(
      new Set([
        "map.b5",
        "blocks.b3",
        "words.la mesa",
        "topics.Все вещи которые стоят в нашей спальне",
      ]),
    );
    expect(runCodeChecks(soundDraft, checks)).toEqual([]);
  });

  it("holds no part that no check named", () => {
    expect(reads(narrowAnswer)).toBe(true);
    expect(reads({ ...narrowAnswer, about: "О доме." })).toBe(false);
    expect(reads({ ...narrowAnswer, lessonWords: [] })).toBe(false);
    expect(reads({ ...narrowAnswer, blocks: [soundDraft.blocks[0]] })).toBe(false);
    expect(reads({ ...narrowAnswer, map: [soundDraft.map[0]] })).toBe(false);
    expect(reads({ ...narrowAnswer, words: [{ word: "la silla", translation: "стул" }] })).toBe(
      false,
    );
    expect(reads({ ...narrowAnswer, topics: [{ topic: "Дом и уборка", name: "Дом" }] })).toBe(
      false,
    );
    expect(reads({ ...soundDraft, noLanguage: false })).toBe(false);
  });

  it("is the whole answer when a fault belongs to no one item", () => {
    expect(fixShape([...violations, { message: "У блоков повторяется id." }])).toBeUndefined();
  });

  it("repairs every fault, and keeps each right item", () => {
    const fixed = withFixedParts(faultyDraft, narrowAnswer, violations);
    expect(fixed).toEqual(soundDraft);
    expect(runCodeChecks(fixed, checks)).toEqual([]);
  });

  it("answers at most a fifth of what the whole answer holds", () => {
    const { words: _, ...answer } = soundDraft;
    const whole = JSON.stringify({ ...answer, knownWords: [], noLanguage: false });
    expect(answerShape.read(whole).ok).toBe(true);
    expect(JSON.stringify(narrowAnswer).length * 5).toBeLessThanOrEqual(whole.length);
  });
});

describe("the fixes of the check against the language norm", () => {
  const forms = (...rows: string[][]): RuleView => ({
    kind: "table",
    table: { columns: ["Кто", "Кого? кому?"], rows: rows.map((row) => row.map(cell)) },
  });
  const you = ["tú", "te"];
  const we = ["nosotros", "nos"];
  const allOfYou = ["vosotros", "os"];
  const written = {
    ...digest([first(forms(you, we)), second(forms(you, we))]),
    lessonWords: [{ word: "estar parado", translation: "стоять" }],
    knownWords: [],
  };
  const fixed = (answer: Partial<NormCheckAnswer>) =>
    withNormFixes(written, { map: [], blocks: [], words: [], ...answer }, checks, () => false);

  it("adds the row of a person that a table of forms lacks", () => {
    const changed = first(forms(you, we, allOfYou));
    expect(fixed({ blocks: [changed] }).blocks).toEqual([changed, written.blocks[1]]);
  });

  it("keeps a part as written when it fails a Code Check, and takes the other parts", () => {
    const long = "очень длинная подпись которую никак нельзя прочитать одним взглядом на уроке";
    const changed = second(forms(you, we, allOfYou));
    expect(fixed({ blocks: [first(forms(you, [long, "nos"])), changed] }).blocks).toEqual([
      written.blocks[0],
      changed,
    ]);
  });

  it("keeps a rule as written when the answer changes the kind of its view", () => {
    const changed = first(formulaView(contraction));
    expect(fixed({ blocks: [changed] }).blocks).toEqual(written.blocks);
  });

  it("changes the word that `was` names, and adds the common word beside a local one", () => {
    const { lessonWords, words } = fixed({
      words: [
        { was: "estar parado", word: "estar parado", translation: "стоять (в Латинской Америке)" },
        { word: "estar de pie", translation: "стоять (в Испании)" },
        { was: "estar sentado", word: "estar sentado", translation: "сидеть" },
      ],
    });
    expect(lessonWords).toEqual([
      { word: "estar parado", translation: "стоять (в Латинской Америке)" },
      { word: "estar de pie", translation: "стоять (в Испании)" },
    ]);
    expect(words.map((w) => w.word)).toEqual(["estar parado", "estar de pie"]);
  });
});
