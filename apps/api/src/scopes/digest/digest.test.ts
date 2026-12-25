// The Code Checks of formulas and pairs «было → надо» (ADR 0041), and what code drops at the fix
// limit.
import { describe, expect, it } from "vitest";
import type {
  Digest,
  DigestBlock,
  RuleView,
} from "../../../../../libs/contract/src/server/api.schemas.ts";
import { embeddedPlaybook } from "../playbook/index.ts";
import {
  type DigestViolation,
  brokenParts,
  fixSections,
  heardOnlyExamples,
  runCodeChecks,
  violationTexts,
  withFixedParts,
  withSimpleViews,
  withoutWrongParts,
} from "./digest.ts";
import { builtFromParts } from "./formula.ts";
import { sameSides, usedAsCorrect } from "./pairs.ts";

const checks = embeddedPlaybook().checks;

const formula = (result: string | undefined, ...parts: string[]) => ({
  parts: parts.map((text) => ({ text, changed: false })),
  ...(result && { result }),
});
const cell = (text: string) => ({ segments: [{ text, changed: false }] });
const pair = (wrong: string, right: string) => ({ wrong, right: cell(right) });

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
const correction = (...corrections: ReturnType<typeof pair>[]): RuleView => ({
  kind: "correction",
  corrections,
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

const digest = (blocks: DigestBlock[], mistakes: Digest["mistakes"] = []): Digest => ({
  about: "Как говорить о планах.",
  map: blocks.map((b) => ({ title: b.title, blockId: b.id })),
  blocks,
  mistakes,
  words: [],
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

describe("a pair «было → надо»", () => {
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
  ])("teaches a mistake when a text has %s", (_, texts) => {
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

describe("runCodeChecks: formulas and pairs", () => {
  const written = ["Tengo que estudiar."];
  const check = (blocks: DigestBlock[], mistakes: Digest["mistakes"] = []) =>
    violationTexts(runCodeChecks(digest(blocks, mistakes), checks, written));

  it("passes sound formulas and pairs", () => {
    expect(
      check(
        [first(tableView(contraction))],
        [{ wrong: "Hay muchos libros", right: "Hay unos libros" }],
      ),
    ).toEqual([]);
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

  it.each([
    ["two equal sides", "No me gustáis", "No me gustáis"],
    ["a written file", "Tengo que estudiar", "Tengo de estudiar"],
    ["an example", "Voy al cine", "Voy a cine"],
    ["a table", "voy al", "voy a"],
  ])("refuses a mistake with %s", (_, wrong, right) => {
    expect(check([first(tableView(contraction))], [{ wrong, right }])).toEqual([
      expect.stringContaining(wrong),
    ]);
  });

  it.each([
    ["two equal sides", pair("No me gustáis", "No me gustáis"), "обе части одинаковые"],
    ["a correct wrong side", pair("Voy al cine", "Voy a cine"), "как верная фраза"],
  ])("refuses a correction view with %s", (_, wrong, message) => {
    expect(check([first(correction(wrong))])).toEqual([expect.stringContaining(message)]);
  });
});

describe("the Digest at the fix limit", () => {
  const save = (of: Digest) => withSimpleViews(withoutWrongParts(of, []), 6);

  it("drops the pairs that teach no mistake", () => {
    const real = { wrong: "Voy a el cine.", right: "Voy al cine." };
    const equal = { wrong: "No me gustáis", right: "No me gustáis" };
    const used = { wrong: "Voy al cine", right: "Voy a cine" };
    const kept = pair("a el", "al");
    const view = correction(pair("al", "al"), kept, pair("Voy al cine", "Voy a cine"));
    const saved = save(digest([first(view)], [equal, real, used]));
    expect(saved.mistakes).toEqual([real]);
    expect(saved.blocks[0]?.view).toEqual(correction(kept));
  });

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

  it.each([
    ["a wrong formula view", formulaView(contraction, paso)],
    ["a correction view with no pair left", correction(pair("al", "al"))],
  ])("shows %s as a simple table", (_, view) => {
    const saved = save(digest([first(view)]));
    expect(saved.blocks[0]?.view).toMatchObject({
      kind: "simple",
      table: { columns: ["Форма", "Пример", "Перевод"] },
    });
  });
});

describe("the fix of a Digest", () => {
  const wrong = { wrong: "Hay unos libros", right: "Hay unos libros" };
  const draft = digest([first(tableView(contraction)), second(formulaView(paso))], [wrong]);
  const inPart = (...parts: DigestViolation["part"][]) =>
    parts.map((part) => ({ message: "Плохо.", ...(part && { part }) }));
  const renamed = (id: string) => block(id, "Новое правило", tableView(contraction));
  const fix: Digest = {
    about: "Новое.",
    map: [{ title: "Другая ветка", blockId: "b1" }],
    blocks: [renamed("b1"), renamed("b2")],
    mistakes: [],
    words: [],
  };

  it("names the part of each violation", () => {
    const map = [...draft.map, { title: "Третье правило", blockId: "b3" }];
    const violations = runCodeChecks({ ...draft, map }, checks);
    expect(new Set(violations.map((v) => v.part))).toEqual(
      new Set(["map", "blocks.b2", "mistakes"]),
    );
  });

  it("asks only for the broken parts, or for all when a violation has no one part", () => {
    expect(brokenParts(draft, inPart("blocks.b2", "mistakes"))).toEqual({
      blocks: [draft.blocks[1]],
      mistakes: draft.mistakes,
    });
    const { about, map, blocks, mistakes, words } = draft;
    expect(brokenParts(draft, inPart("map", undefined))).toEqual({
      about,
      map,
      blocks,
      mistakes,
      words,
    });
  });

  it("gives the fix of a map the id and title of every block", () => {
    const sent = (section: string) => JSON.parse(section.slice(section.indexOf("\n\n")));
    const [broken, blocks] = fixSections(draft, inPart("map"));
    expect(sent(broken!)).toEqual({ map: draft.map });
    expect(sent(blocks!)).toEqual([
      { id: "b1", title: "Первое правило" },
      { id: "b2", title: "Второе правило" },
    ]);
    expect(fixSections(draft, inPart("blocks.b2"))).toHaveLength(1);
    expect(fixSections(draft, inPart("map", undefined))).toHaveLength(1);
  });

  it("takes only the broken parts from the fix", () => {
    expect(withFixedParts(draft, fix, inPart("blocks.b2", "mistakes"))).toEqual({
      ...draft,
      blocks: [draft.blocks[0], fix.blocks[1]],
      mistakes: [],
    });
    expect(withFixedParts(draft, fix, inPart("about", "map"))).toEqual({
      ...draft,
      about: fix.about,
      map: fix.map,
    });
    expect(withFixedParts(draft, fix, inPart(undefined))).toEqual(fix);
  });

  it("keeps a broken part that the fix does not answer", () => {
    const silent = { ...fix, about: "", map: [], blocks: [] };
    const worded = { ...draft, words: [{ word: "ayer", translation: "вчера" }] };
    const parts = inPart("about", "map", "blocks.b2", "words");
    expect(withFixedParts(worded, silent, parts)).toEqual(worded);
  });

  const lessonWord = (word: string, example: string) => ({ word, translation: "—", example });
  const lesson = {
    ...draft,
    lessonWords: [lessonWord("ir", "Voy al cine."), lessonWord("pan", "Compro pan.")],
  };
  const answered = { ...fix, lessonWords: [lessonWord("pan", "El pan es rico.")] };

  it("faults the lesson words whose example is heard only", () => {
    const heard = (phrase: string) => phrase === "Compro pan.";
    expect(heardOnlyExamples(lesson.lessonWords, heard)).toEqual([
      { message: expect.stringContaining("«pan»"), part: "lessonWords" },
    ]);
    expect(heardOnlyExamples(lesson.lessonWords, () => false)).toEqual([]);
  });

  it("fixes the lesson words by their text, and only when they hold a violation", () => {
    const parts = inPart("lessonWords");
    expect(brokenParts(lesson, parts)).toEqual({ lessonWords: lesson.lessonWords });
    expect(withFixedParts(lesson, answered, parts)).toEqual({
      ...lesson,
      lessonWords: [lesson.lessonWords[0], answered.lessonWords[0]],
    });
    expect(brokenParts(lesson, inPart(undefined))).not.toHaveProperty("lessonWords");
    expect(withFixedParts(lesson, answered, inPart(undefined)).lessonWords).toEqual(
      lesson.lessonWords,
    );
  });
});
