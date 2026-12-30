// When «Скачать» shows. What a press does is in DownloadButton.screenshot.tsx, in a browser.
import {
  getMaterialsGetDigestQueryKey,
  getProfileMaterialsListMaterialsQueryKey,
  getProfilesGetDictionaryQueryKey,
  getProfilesGetTextbookQueryKey,
} from "@airepetitor/contract/react-query";
import { QueryClient, QueryClientProvider, type QueryKey } from "@tanstack/react-query";
import { type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type * as SerbianScript from "@/shared/serbian/script.tsx";
import type { LanguageCode } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { DICTIONARY, DIGEST, MATERIAL_LIST, TEXTBOOK } from "../../screenshot/fixtures.ts";
import { DownloadButton } from "./index.ts";

// The choice of Serbian script lives in the browser, so a static page has none to read.
vi.mock("@/shared/serbian/script.tsx", async (original) => ({
  ...(await original<typeof SerbianScript>()),
  useSerbianScript: () => ["latin", () => undefined],
}));

const notebook = (language: LanguageCode = "es", id = "p1") => ({
  id,
  language,
  name: "Испанский",
});

type Target = ComponentProps<typeof DownloadButton>["target"];

/** The button with a cache that holds the answers of these reads. */
function draw(target: Target, answers: [QueryKey, unknown][]) {
  const client = new QueryClient();
  for (const [key, data] of answers) client.setQueryData(key, { status: 200, data });
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <DownloadButton target={target} />
    </QueryClientProvider>,
  );
}

const dictionary = (data: object = DICTIONARY, id = "p1"): [QueryKey, unknown] => [
  getProfilesGetDictionaryQueryKey(id),
  data,
];
const textbook = (data: object = TEXTBOOK, id = "p1"): [QueryKey, unknown] => [
  getProfilesGetTextbookQueryKey(id),
  data,
];
const lessons = (data: object = MATERIAL_LIST, id = "p1"): [QueryKey, unknown] => [
  getProfileMaterialsListMaterialsQueryKey(id),
  data,
];
const digest: [QueryKey, unknown] = [getMaterialsGetDigestQueryKey("m1"), DIGEST];

const NO_WORDS = { choices: [], topics: [] };
const NO_TOPICS = { sections: [] };
const NO_LESSONS = { items: [] };

const TARGETS: [string, (language?: LanguageCode) => Target, [QueryKey, unknown]][] = [
  ["«Словарь»", (l) => ({ part: "dictionary", notebook: notebook(l) }), dictionary()],
  ["«Учебник»", (l) => ({ part: "textbook", notebook: notebook(l) }), textbook()],
  ["a lesson", (l) => ({ part: "lesson", notebook: notebook(l), materialId: "m1" }), digest],
];

describe("«Скачать»", () => {
  it.each(TARGETS)("is a quiet button of %s", (_, target, answer) => {
    const out = draw(target(), [answer]);
    expect(out).toContain(">Скачать</button>");
    // Not the yellow main button.
    expect(out).not.toContain("stroke-action");
  });

  it.each(TARGETS)("is not there for %s while it is read", (_, target) => {
    expect(draw(target(), [])).toBe("");
  });

  it.each(TARGETS)("is not there for %s of a zh, ja or ko notebook", (_, target, answer) => {
    for (const language of ["zh", "ja", "ko"] as const)
      expect(draw(target(language), [answer])).toBe("");
  });

  it("is not there with nothing to show", () => {
    expect(draw({ part: "dictionary", notebook: notebook() }, [dictionary(NO_WORDS)])).toBe("");
    expect(draw({ part: "textbook", notebook: notebook() }, [textbook(NO_TOPICS)])).toBe("");
  });
});

describe("«Скачать» of a whole notebook", () => {
  const whole: Target = { part: "notebook", notebooks: [notebook()] };
  const empty = [dictionary(NO_WORDS), textbook(NO_TOPICS), lessons(NO_LESSONS)];

  it.each([
    ["words", [dictionary(), textbook(NO_TOPICS), lessons(NO_LESSONS)]],
    ["a textbook", [dictionary(NO_WORDS), textbook(), lessons(NO_LESSONS)]],
    ["a lesson", [dictionary(NO_WORDS), textbook(NO_TOPICS), lessons()]],
  ])("is there when the notebook has only %s", (_, answers) => {
    expect(draw(whole, answers)).toContain(">Скачать</button>");
  });

  it("is not there when no notebook has anything to show", () => {
    expect(draw(whole, empty)).toBe("");
    expect(draw({ part: "notebook", notebooks: [] }, [])).toBe("");
    const chinese: Target = { part: "notebook", notebooks: [notebook("zh")] };
    expect(draw(chinese, [dictionary(), textbook(), lessons()])).toBe("");
  });
});
