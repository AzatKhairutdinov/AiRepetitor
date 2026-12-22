import { describe, expect, it } from "vitest";
import { LanguageCode } from "../../../../libs/contract/src/client/api.schemas.ts";
import { hasTrainer } from "./trainer.ts";

describe("hasTrainer", () => {
  it("is true for six languages only", () => {
    expect(Object.values(LanguageCode).filter(hasTrainer).sort()).toEqual([
      "de",
      "en",
      "es",
      "fr",
      "it",
      "sr",
    ]);
  });
});
