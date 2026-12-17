import { describe, expect, it } from "vitest";
import type { Digest } from "../../../../../libs/contract/src/server/api.schemas.ts";
import { embeddedPlaybook } from "../playbook/index.ts";
import { DIGEST_KINDS, type DigestReviewInput, digestReviewMessages, readReview } from "./index.ts";

const digest: Digest = { about: "Про времена.", map: [], blocks: [], mistakes: [], words: [] };
const sources = [{ fileName: "lesson.txt", text: "  Present Simple.  " }];
const playbook = embeddedPlaybook();

const reviewInput = (violations: string[]): DigestReviewInput => ({
  playbook,
  language: "английский",
  draft: digest,
  violations,
  sources,
});

const messages = (violations: string[]) => digestReviewMessages(reviewInput(violations));

describe("digestReviewMessages", () => {
  it("gives the Methodologist's rules, the Digest and the Source texts", () => {
    const [system, user, ...rest] = messages([]);
    expect(rest).toEqual([]);
    expect(system?.role).toBe("system");
    expect(system?.content).toContain(playbook.file("content/templates/digest.md"));
    expect(system?.content).not.toContain("{{language}}");
    expect(user?.role).toBe("user");
    expect(user?.content).toContain("Конспект:\n\n# О чём материал\n\nПро времена.");
    expect(user?.content).toContain("### lesson.txt\n\nPresent Simple.");
    expect(user?.content).not.toContain("Нарушения Проверок кодом");
  });

  it("names the Code Check violations that are left", () => {
    const user = messages(["Слово «важно» запрещено", "Предложение длиннее 20 слов"])[1];
    expect(user?.content).toMatch(
      /^Нарушения Проверок кодом, которые остались:\nСлово «важно» запрещено\nПредложение длиннее 20 слов\n\nКонспект:/,
    );
  });
});

describe("readReview with the Digest kinds", () => {
  it("drops findings of another kind and decides by the findings", () => {
    const review = readReview(
      {
        passed: true,
        errors: [
          { kind: "факт", quote: "a", fix: "b" },
          { kind: "дубль", quote: "c", fix: "d" },
        ],
      },
      DIGEST_KINDS,
    );
    expect(review).toEqual({ passed: false, errors: [{ kind: "факт", quote: "a", fix: "b" }] });
  });
});
