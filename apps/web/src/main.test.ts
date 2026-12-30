import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { firstLoad, src } from "./firstLoad.ts";

const { files, packages } = firstLoad(resolve(src, "main.tsx"));
const loaded = (path: string) => files.has(resolve(src, path));

describe("the first load", () => {
  it.each([
    "scopes/auth/MyData.tsx",
    "scopes/observability/TeamFlows.tsx",
    "scopes/observability/TeamMap.tsx",
    "scopes/economy/TeamCosts.tsx",
    "scopes/extraction/TeamSettings.tsx",
    "scopes/extraction/SourceTextView.tsx",
    "scopes/playbook/TeamStandards.tsx",
    "scopes/intake/MaterialCard.tsx",
    "scopes/textbook/TextbookScreen.tsx",
    "scopes/textbook/DictionaryScreen.tsx",
    "scopes/workouts/TrainerScreen.tsx",
  ])("does not hold %s, which loads when the person opens it", (page) => {
    expect(existsSync(resolve(src, page))).toBe(true);
    expect(loaded(page)).toBe(false);
  });

  it.each([
    "@xyflow/react",
    "elkjs/lib/elk.bundled.js",
    "react-markdown",
    "likec4:react",
    "pdfmake/build/pdfmake.js",
  ])("does not hold the heavy library %s", (name) => {
    expect(packages.has(name)).toBe(false);
  });

  it.each([
    "scopes/auth/SignIn.tsx",
    "scopes/profiles/ChooseProfile.tsx",
    "scopes/profiles/ChooseLanguage.tsx",
    "scopes/profiles/ProfileLayout.tsx",
    "scopes/profiles/ProfileHome.tsx",
  ])("holds %s, which the first page needs", (page) => {
    expect(loaded(page)).toBe(true);
  });
});
