import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const src = dirname(fileURLToPath(import.meta.url));

// A static import or re-export, as written: `import X from "a"`, `import { X } from "a"`,
// `import * as X from "a"`, `import "a"`, `export { X } from "a"`. A type import and a
// dynamic `import("a")` are not in the pattern: they bring no code into the first load.
const STATIC_IMPORT =
  /^(?:import|export)\s+(?!type\b)(?:[\w$]+\s*,?\s*)?(?:\{[^}]*\}|\*\s+as\s+[\w$]+)?\s*from\s+"([^"]+)"|^import\s+"([^"]+)"/gm;

/** The first load: every file and package that `main.tsx` reaches through static imports. */
function firstLoad(entry: string): { files: Set<string>; packages: Set<string> } {
  const files = new Set<string>();
  const packages = new Set<string>();
  const queue = [entry];
  for (let file = queue.pop(); file; file = queue.pop()) {
    if (files.has(file)) continue;
    files.add(file);
    for (const m of readFileSync(file, "utf8").matchAll(STATIC_IMPORT)) {
      const from = m[1] ?? m[2];
      const local = from.startsWith("@/")
        ? resolve(src, from.slice(2))
        : from.startsWith(".")
          ? resolve(dirname(file), from)
          : null;
      if (local === null) packages.add(from);
      else if (existsSync(local) && /\.tsx?$/.test(local)) queue.push(local);
    }
  }
  return { files, packages };
}

const { files, packages } = firstLoad(resolve(src, "main.tsx"));
const loaded = (path: string) => files.has(resolve(src, path));

// The textbook index also exports `TextbookPanel`, for the material card; the bundler drops it from the
// first load, since only the card uses it, so the test names the page and not the panel.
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
  ])("does not hold %s, which loads when the person opens it", (page) => {
    expect(existsSync(resolve(src, page))).toBe(true);
    expect(loaded(page)).toBe(false);
  });

  it.each(["@xyflow/react", "elkjs/lib/elk.bundled.js", "react-markdown", "likec4:react"])(
    "does not hold the heavy library %s",
    (name) => {
      expect(packages.has(name)).toBe(false);
    },
  );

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
