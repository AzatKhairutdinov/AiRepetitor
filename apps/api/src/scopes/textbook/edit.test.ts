import { describe, expect, it } from "vitest";
import type { Digest, TextbookEdit } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { digestText, proveReview, readReview } from "../digest/index.ts";
import { embeddedPlaybook } from "../playbook/index.ts";
import { wordViolations } from "./dictionary.ts";
import { EDIT_KINDS, type EditReviewInput, editReviewMessages } from "./index.ts";
import { buildView, editShape, editText, sectionTitles } from "./textbook.ts";
import { FIXED_TOPICS } from "./topics.ts";
import { cleanEdit } from "./wordFields.ts";

const digest: Digest = { about: "Про времена.", map: [], blocks: [], mistakes: [], words: [] };
const edit: TextbookEdit = {
  createTopics: [],
  createEntries: [],
  updateEntries: [],
  upsertAngles: [],
  removeAngles: [],
  links: [],
  dictionaryWords: [],
};
const playbook = embeddedPlaybook();

const reviewInput = (violations: string[], previous: Digest | null): EditReviewInput => ({
  materialId: "m1",
  playbook,
  language: "английский",
  digest,
  previous,
  view: buildView({ topics: [], entries: [], angles: [], links: [], sources: [] }),
  titles: sectionTitles(playbook),
  edit,
  violations,
});

const messages = (violations: string[], previous: Digest | null = null) =>
  editReviewMessages(reviewInput(violations, previous));

describe("editReviewMessages", () => {
  it("gives the Methodologist's rules, the Digest and the edit", () => {
    const [system, user, ...rest] = messages([]);
    expect(rest).toEqual([]);
    expect(system?.role).toBe("system");
    expect(system?.content).toContain(playbook.file("content/templates/textbook.md"));
    expect(system?.content).not.toContain("{{language}}");
    expect(user?.role).toBe("user");
    expect(user?.content).toContain("# Конспект нового материала\n\n# О чём материал");
    expect(user?.content).toContain("# Пункты до правки");
    expect(user?.content).toContain("# Правка");
    expect(user?.content).not.toContain("Нарушения Проверок кодом");
  });

  it("names the Code Check violations that are left", () => {
    expect(messages(["Дубль пункта"])[1]?.content).toMatch(
      /^Нарушения Проверок кодом, которые остались:\nДубль пункта\n\n# Конспект/,
    );
  });

  it("names the word examples with the middle of a sentence left out", () => {
    const words = [
      { topic: "Дом", word: "mesa", translation: "стол", example: "La mesa en la cocina." },
      { topic: "Дом", word: "cocina", translation: "кухня", example: "está en la cocina" },
    ];
    const kitchen: Digest = {
      ...digest,
      blocks: [
        {
          id: "b1",
          title: "Дом",
          rules: ["La mesa está en la cocina."],
          examples: [],
        },
      ],
    };
    const input = { ...reviewInput([], null), digest: kitchen };
    const user = editReviewMessages({ ...input, edit: { ...edit, dictionaryWords: words } })[1];
    expect(user?.content).toMatch(
      /^Примеры слов, сокращённые из предложения Конспекта: «La mesa en la cocina\.»\. Это не «добавлено», если фраза законченная и смысл тот же\. Если фраза незаконченная или смысл другой, это «факт»\.\n\n# Конспект/,
    );
    expect(editReviewMessages(input)[1]?.content).not.toContain("сокращённые");
  });

  it("shows the previous Digest when the Material is processed again", () => {
    const again = messages([], { ...digest, about: "Старый конспект." })[1]?.content;
    expect(again).toContain("Старый конспект.");
    expect(messages([])[1]?.content).not.toContain("Старый конспект.");
  });
});

describe("readReview with the edit kinds", () => {
  it("keeps the kinds of the edit review", () => {
    const review = readReview(
      {
        passed: false,
        errors: [
          { kind: "дубль", quote: "a", fix: "b" },
          { kind: "шаблон", quote: "c", fix: "d" },
        ],
      },
      EDIT_KINDS,
    );
    expect(review.errors).toEqual([{ kind: "дубль", quote: "a", fix: "b" }]);
  });
});

describe("proveReview with an edit", () => {
  const view = buildView({ topics: [], entries: [], angles: [], links: [], sources: [] });
  const earlier: Digest = { ...digest, about: "Прежний конспект про вопросы." };
  const found = { kind: "факт" as const, quote: "Про времена", fix: "x" };

  it("searches the source quote in the Конспект and in the earlier Конспект", () => {
    const text = "Про времена и про вопросы.";
    const sources = [digest, earlier].map(digestText);
    const subject = { text, sources };
    const inDigest = { ...found, sourceQuote: "О чём материал Про времена" };
    const inEarlier = { ...found, sourceQuote: "Прежний конспект про вопросы" };
    const nowhere = { ...found, sourceQuote: "Конспект про падежи" };
    expect(proveReview({ errors: [inDigest, inEarlier, nowhere] }, subject)).toEqual({
      passed: false,
      errors: [inDigest, inEarlier],
      dropped: [{ ...nowhere, reason: "source quote not found" }],
    });
    expect(editText(view, sectionTitles(playbook), edit)).not.toContain(nowhere.sourceQuote);
  });
});

describe("the Dictionary in the texts of an edit", () => {
  const view = buildView({ topics: [], entries: [], angles: [], links: [], sources: [] });
  const titles = sectionTitles(playbook);

  it("shows the Methodologist every field of a word", () => {
    const words = [
      {
        topic: "Дом",
        word: "mesa",
        article: "la",
        translation: "стол",
        example: "La mesa.",
      },
      { topic: "Общение", word: "hablar", preposition: "con", translation: "говорить" },
    ];
    expect(editText(view, titles, { ...edit, dictionaryWords: words })).toBe(
      "## Слова для Словаря\n- Тема «Дом»: mesa — стол\n  - артикль у «mesa»: la\n  - пример у «mesa»: La mesa.\n- Тема «Общение»: hablar — говорить\n  - предлог у «hablar»: con",
    );
  });

  it("names every fixed Topic in the Tutor's instructions", () => {
    const instructions = playbook.file("content/tutor/textbook.md");
    for (const { title } of FIXED_TOPICS) expect(instructions).toContain(`«${title}»`);
  });

  it("reads a Topic outside the list as none, and keeps the rest of the edit", () => {
    const words = ["Дом и быт", "Мебель", null].map((topic) => ({
      topic,
      word: "mesa",
      translation: "стол",
    }));
    const answer = editShape.read(JSON.stringify({ ...edit, dictionaryWords: words }));
    if (!answer.ok) throw new Error(answer.errors.join("; "));
    expect(answer.value.dictionaryWords.map((w) => w.topic)).toEqual([
      "Дом и быт",
      undefined,
      undefined,
    ]);
  });
});

describe("the words of the Tutor's answer", () => {
  it("are cleaned before the Code Checks read them", () => {
    const answer = editShape.read(
      JSON.stringify({
        ...edit,
        dictionaryWords: [
          {
            topic: "Дом и быт",
            word: "tostadora",
            partOfSpeech: "noun",
            translation: "тостер",
            article: "de",
            preposition: null,
            example: "La cama está al lado.",
          },
        ],
      }),
    );
    if (!answer.ok) throw new Error(answer.errors.join("; "));
    const cleaned = cleanEdit(answer.value, "es", digest);

    expect(cleaned.dictionaryWords).toEqual([
      { topic: "Дом и быт", word: "tostadora", translation: "тостер" },
    ]);
    expect(wordViolations(answer.value, digest)).toHaveLength(1);
    expect(wordViolations(cleaned, digest)).toEqual([]);
  });
});
