import { describe, expect, it } from "vitest";
import type { Digest, TextbookEdit } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { readReview } from "../digest/index.ts";
import { embeddedPlaybook } from "../playbook/index.ts";
import { EDIT_KINDS, type EditReviewInput, editReviewMessages } from "./index.ts";
import { buildView, sectionTitles } from "./textbook.ts";

const digest: Digest = { about: "Про времена.", map: [], blocks: [], mistakes: [], words: [] };
const edit: TextbookEdit = {
  createTopics: [],
  createEntries: [],
  updateEntries: [],
  upsertAngles: [],
  removeAngles: [],
  links: [],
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
