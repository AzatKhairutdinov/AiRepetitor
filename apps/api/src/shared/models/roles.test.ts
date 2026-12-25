import { describe, expect, it } from "vitest";
import type { Env } from "../env.ts";
import { lessonModel, methodologistModel, textbookMethodologistModel } from "./roles.ts";

const env = (settings: Partial<Env>) => ({ DEEPINFRA_API_KEY: "k", ...settings }) as Env;

describe("the lesson model", () => {
  it("is GPT-6.2 Sol of OpenAI with the OpenAI key by default", () => {
    expect(lessonModel(env({ OPENAI_API_KEY: "o" }))).toEqual({
      baseUrl: "https://api.openai.com/v1",
      model: "gpt-6.2-sol",
      apiKey: "o",
      openai: true,
    });
    expect(lessonModel(env({})).apiKey).toBeUndefined();
  });

  it("lets the two override settings win over the default", () => {
    const settings = { LESSON_BASE_URL: "https://proxy.test/v1", LESSON_MODEL: "vendor/lesson" };
    expect(lessonModel(env(settings))).toMatchObject({
      baseUrl: "https://proxy.test/v1",
      model: "vendor/lesson",
    });
  });
});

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
