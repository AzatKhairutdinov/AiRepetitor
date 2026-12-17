import { describe, expect, it } from "vitest";
import type { Env } from "../env.ts";
import { methodologistModel, textbookMethodologistModel } from "./roles.ts";

const env = (settings: Partial<Env>) => ({ DEEPINFRA_API_KEY: "k", ...settings }) as Env;

describe("the Methodologist roles", () => {
  it("use Qwen3.6-27B by default, for the Digest and for Textbook edits", () => {
    expect(methodologistModel(env({})).model).toBe("Qwen/Qwen3.6-27B");
    expect(textbookMethodologistModel(env({})).model).toBe("Qwen/Qwen3.6-27B");
  });

  it("let the two override settings win over the default", () => {
    const settings = {
      METHODOLOGIST_MODEL: "vendor/digest",
      TEXTBOOK_METHODOLOGIST_MODEL: "vendor/textbook",
    };
    expect(methodologistModel(env(settings)).model).toBe("vendor/digest");
    expect(textbookMethodologistModel(env(settings)).model).toBe("vendor/textbook");
  });
});
