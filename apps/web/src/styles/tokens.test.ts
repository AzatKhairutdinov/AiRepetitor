import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

const tokens = read("./tokens.css");
const code = tokens.replace(/\/\*[\s\S]*?\*\//g, "");
const teamFlows = read("../screens/TeamFlows.tsx");

/** The `--name: value` pairs of one CSS block. */
function declarations(block: string): Map<string, string> {
  const pairs = [...block.matchAll(/(--[\w-]+):\s*([^;]+);/g)];
  return new Map(pairs.map((m): [string, string] => [m[1], m[2].trim()]));
}

// The first `:root` block holds the light tokens; the one in the dark media query, the dark ones.
const light = declarations(/^:root \{([^}]*)\}/m.exec(code)![1]);
const dark = declarations(
  /@media screen and \(prefers-color-scheme: dark\) \{\s*:root \{([^}]*)\}/.exec(code)![1],
);

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const groups = [1, 2, 3, 4, 5, 6, 7].map((n) => `--group-${n}`);

describe("light tokens", () => {
  it("keep the study colours the screens had before the move", () => {
    const study: [string, string][] = [
      ["--ink", "#16171c"],
      ["--mute", "#5b5e6b"],
      ["--line", "#e3e4ea"],
      ["--soft", "#f4f5f9"],
      ["--changed", "#c2410c"],
      ["--group-1", "#2a6fdb"],
      ["--group-2", "#d9480f"],
      ["--group-3", "#0c8a5b"],
      ["--group-4", "#8a3ffc"],
      ["--group-5", "#c2185b"],
      ["--group-6", "#b7791f"],
      ["--group-7", "#00838f"],
    ];
    for (const [token, color] of study) expect(light.get(token), token).toBe(color);
  });

  it("keep the colours of the six step owners", () => {
    const owners = {
      tutor: "#cfe3ff",
      methodologist: "#ffd9e6",
      worker: "#ffe8c2",
      code: "#d8f3dc",
      system: "#e9e9ef",
      learner: "#fff3b0",
    };
    for (const [owner, color] of Object.entries(owners)) {
      expect(light.get(`--owner-${owner}`), owner).toBe(color);
    }
  });

  it("give TeamFlows a ready class for each step owner, with no colour of its own", () => {
    for (const owner of ["tutor", "methodologist", "worker", "code", "system", "learner"]) {
      expect(teamFlows).toContain(`${owner}: "bg-owner-${owner} text-foreground"`);
    }
    expect(teamFlows).not.toMatch(/#[0-9a-f]{3,6}\b/i);
    expect(teamFlows).not.toContain("style=");
  });
});

describe("dark tokens", () => {
  it("give every colour a dark value", () => {
    expect([...dark.keys()].sort()).toEqual([...light.keys()].sort());
  });

  const pairs: [string, string][] = [];
  for (const surface of ["--surface", "--card-surface", "--soft"]) {
    for (const text of ["--ink", "--mute", "--changed", ...groups]) pairs.push([text, surface]);
  }
  for (const owner of ["tutor", "methodologist", "worker", "code", "system", "learner"]) {
    pairs.push(["--ink", `--owner-${owner}`]);
  }
  pairs.push(["--surface", "--ink"], ["--on-changed", "--changed"]);

  it.each(pairs)("%s on %s reads with a contrast of 4.5 or more", (text, surface) => {
    expect(contrast(dark.get(text)!, dark.get(surface)!)).toBeGreaterThanOrEqual(4.5);
  });
});

describe("tokens.css", () => {
  it("binds the dark: variant to the device, with no class and no switch", () => {
    expect(code).toContain(
      "@custom-variant dark (@media screen and (prefers-color-scheme: dark));",
    );
    expect(code).not.toContain(".dark");
  });

  it("loads no Tailwind base reset, so the screens keep their look", () => {
    expect(code).not.toMatch(/@import "tailwindcss"|tailwindcss\/preflight/);
  });
});
