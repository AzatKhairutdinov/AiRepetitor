import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

const tokens = read("./tokens.css");
const code = tokens.replace(/\/\*[\s\S]*?\*\//g, "");
const teamFlows = read("../scopes/observability/TeamFlows.tsx");
const mapColours = read("../../../../architecture/specification.c4");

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

/** The linear sRGB channels of an `oklch(L C H)` colour, clipped to the sRGB range. */
function linearRgb(color: string): number[] {
  const match = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/.exec(color);
  if (!match) throw new Error(`Not an oklch colour: ${color}`);
  const [lightness, chroma, hue] = match.slice(1).map(Number);
  const a = chroma * Math.cos((hue * Math.PI) / 180);
  const b = chroma * Math.sin((hue * Math.PI) / 180);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((c) => Math.min(1, Math.max(0, c)));
}

/** The relative luminance (WCAG) of an `oklch(L C H)` colour, clipped to sRGB. */
function luminance(color: string): number {
  const [r, g, b] = linearRgb(color);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The `#rrggbb` form of an `oklch(L C H)` colour, for tools that take no oklch. */
function hex(color: string): string {
  const channel = (c: number) => {
    const gamma = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
    return Math.round(gamma * 255)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${linearRgb(color).map(channel).join("")}`;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const groups = [1, 2, 3, 4, 5, 6, 7].map((n) => `--group-${n}`);

/** The hue (degrees) of an `oklch(L C H)` colour. */
const hueOf = (color: string) => Number(/^oklch\([\d.]+ [\d.]+ ([\d.]+)\)$/.exec(color)![1]);

/** How far two hues are apart on the colour wheel. */
const hueGap = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));

describe("light tokens", () => {
  it("take the Stone base and the Indigo accent of the shadcn theme", () => {
    const base: [string, string][] = [
      ["--ink", "oklch(0.147 0.004 49.25)"],
      ["--line", "oklch(0.923 0.003 48.717)"],
      ["--soft", "oklch(0.97 0.001 106.424)"],
      ["--brand", "oklch(0.511 0.262 276.966)"],
    ];
    for (const [token, color] of base) expect(light.get(token), token).toBe(color);
  });

  it("keep the meaning of the branch and status colours, in both schemes", () => {
    // The hue each colour had before the new base: blue, orange, green, purple, pink, amber, teal.
    const hues: [string, number][] = [
      ["--changed", 38],
      ["--group-1", 259],
      ["--group-2", 38],
      ["--group-3", 160],
      ["--group-4", 295],
      ["--group-5", 6],
      ["--group-6", 70],
      ["--group-7", 206],
      ["--owner-tutor", 257],
      ["--owner-methodologist", 355],
      ["--owner-worker", 80],
      ["--owner-code", 150],
      ["--owner-learner", 99],
    ];
    for (const [token, hue] of hues) {
      expect(hueGap(hueOf(light.get(token)!), hue), `light ${token}`).toBeLessThanOrEqual(15);
      expect(hueGap(hueOf(dark.get(token)!), hue), `dark ${token}`).toBeLessThanOrEqual(15);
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

describe("the system map", () => {
  it("takes its colours from the light tokens", () => {
    // Each colour of architecture/specification.c4 names its token in a trailing comment.
    const colours = [...mapColours.matchAll(/^\s*color [\w-]+ (#[0-9a-f]{6}) \/\/ (--[\w-]+)$/gm)];
    expect(colours.length).toBeGreaterThan(0);
    for (const [, value, token] of colours) expect(value, token).toBe(hex(light.get(token)!));
  });
});

describe("dark tokens", () => {
  it("give every colour a dark value", () => {
    expect([...dark.keys()].sort()).toEqual([...light.keys()].sort());
  });

  const pairs: [string, string][] = [];
  for (const surface of ["--surface", "--card-surface", "--soft"]) {
    for (const text of ["--ink", "--mute", "--brand", "--changed", ...groups])
      pairs.push([text, surface]);
  }
  for (const owner of ["tutor", "methodologist", "worker", "code", "system", "learner"]) {
    pairs.push(["--ink", `--owner-${owner}`]);
  }
  pairs.push(["--surface", "--ink"], ["--on-changed", "--changed"], ["--on-brand", "--brand"]);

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
