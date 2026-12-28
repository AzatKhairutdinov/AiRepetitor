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

// The first `:root` block holds the light tokens; the one under the dark mark, the dark ones.
const light = declarations(/^:root \{([^}]*)\}/m.exec(code)![1]);
const dark = declarations(
  /@media screen \{\s*:root:where\(\[data-theme="dark"\]\) \{([^}]*)\}/.exec(code)![1],
);

/** The parts of an `oklch(L C H)` or an `oklch(L C H / A%)` colour. */
function parse(color: string) {
  const match = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+)%)?\)$/.exec(color);
  if (!match) throw new Error(`Not an oklch colour: ${color}`);
  const [lightness, chroma, hue] = match.slice(1, 4).map(Number);
  return { lightness, chroma, hue, alpha: match[4] === undefined ? 1 : Number(match[4]) / 100 };
}

/** The linear sRGB channels of a colour, clipped to the sRGB range; its alpha is left out. */
function linearRgb(color: string): number[] {
  const { lightness, chroma, hue } = parse(color);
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

/** The sRGB channels (0 to 1) of a colour: the numbers a browser draws and mixes. */
const srgb = (color: string) =>
  linearRgb(color).map((c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055));

/** The `#rrggbb` form of an `oklch(L C H)` colour, for tools that take no oklch. */
function hex(color: string): string {
  const channel = (c: number) =>
    Math.round(c * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${srgb(color).map(channel).join("")}`;
}

/** The relative luminance (WCAG) of sRGB channels. */
function luminance(channels: number[]): number {
  const [r, g, b] = channels.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The contrast (WCAG) of two colours; each is a colour or the channels of a mix. */
function contrast(a: string | number[], b: string | number[]): number {
  const [hi, lo] = [a, b]
    .map((c) => luminance(typeof c === "string" ? srgb(c) : c))
    .sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const groups = [1, 2, 3, 4, 5, 6, 7].map((n) => `--group-${n}`);

/** The text on the cover and on the solid yellow: pairs of both schemes. */
const coverAndAction: [string, string][] = [
  ["--on-cover", "--cover"],
  ["--on-cover", "--cover-tab"],
  ["--on-action", "--action"],
];

/** The yellow strokes, the only see-through colours: the paper and its squares show through them. */
const strokes = ["--marker", "--action-stroke", "--action-hover"];

/** The text on each yellow stroke. */
const onStrokes: [string, string][] = [
  ["--ink", "--marker"],
  ["--brand-on-marker", "--marker"],
  ["--on-action", "--action-stroke"],
  ["--on-action", "--action-hover"],
];

/** The channels that a see-through colour draws over an opaque ground. */
function over(color: string, ground: string): number[] {
  const { alpha } = parse(color);
  const below = srgb(ground);
  return srgb(color).map((c, i) => alpha * c + (1 - alpha) * below[i]!);
}

/** The hue (degrees) of an `oklch(L C H)` colour. */
const hueOf = (color: string) => Number(/^oklch\([\d.]+ [\d.]+ ([\d.]+)\)$/.exec(color)![1]);

/** How far two hues are apart on the colour wheel. */
const hueGap = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));

describe("light tokens", () => {
  it("take the colours of the notebook look", () => {
    const look: [string, string][] = [
      ["--surface", "#fdfdfb"],
      ["--cover", "#17375f"],
      ["--cover-tab", "#2c5688"],
      ["--grid", "#dfe8f0"],
      ["--margin-line", "#e7a0a0"],
      ["--line", "#b9c9da"],
      ["--brand", "#1f4e8c"],
      ["--ink", "#1b2733"],
      ["--mute", "#53616f"],
      ["--changed", "#b4462f"],
      ["--marker", "#ffcb14"],
      ["--action", "#ffd24a"],
      ["--picture-shade", "#cfe0f4"],
    ];
    for (const [token, color] of look) expect(hex(light.get(token)!), token).toBe(color);
    expect(hex(dark.get("--picture-shade")!)).toBe("#3a5b8a");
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
  pairs.push(...coverAndAction);
  pairs.push(["--surface", "--ink"], ["--on-changed", "--changed"], ["--on-brand", "--brand"]);

  it.each(pairs)("%s on %s reads with a contrast of 4.5 or more", (text, surface) => {
    expect(contrast(dark.get(text)!, dark.get(surface)!)).toBeGreaterThanOrEqual(4.5);
  });
});

describe("the paper", () => {
  const paper: [string, string][] = [...coverAndAction];
  for (const text of ["--ink", "--mute", "--brand", "--changed"])
    paper.push([text, "--card-surface"], [text, "--soft"]);

  it.each(paper)("%s on %s reads with a contrast of 4.5 or more in light", (text, surface) => {
    expect(contrast(light.get(text)!, light.get(surface)!)).toBeGreaterThanOrEqual(4.5);
  });

  it("has no glass: no blur, no shadow, and only the yellow strokes are see-through", () => {
    expect(code).not.toMatch(/backdrop|--glass|blur\(/);
    for (const [token, color] of [...light, ...dark])
      expect(color.includes("/"), token).toBe(strokes.includes(token));
    expect(code).toContain("--shadow-glass: 0 0 #0000;");
  });

  it("lies on the dark cover, with no margin from the browser", () => {
    expect(code).toMatch(
      /@media screen \{\s*body \{\s*margin: 0;\s*background-color: var\(--cover\);/,
    );
  });

  it("prints with no squares and no margin lines", () => {
    expect(code).toMatch(/@media print \{\s*background: none;/);
  });

  it("stands still for a device that asks for reduced motion", () => {
    expect(code).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{[^}]*animation: none !important;\s*transition: none !important;/,
    );
  });
});

describe.each([
  ["light", light],
  ["dark", dark],
])("the yellow strokes in %s", (_, scheme) => {
  // A stroke lies over plain paper or over a line of its squares.
  it.each(onStrokes)("%s on %s reads with a contrast of 4.5 or more", (text, stroke) => {
    for (const ground of ["--card-surface", "--grid"]) {
      const mixed = over(scheme.get(stroke)!, scheme.get(ground)!);
      expect(contrast(scheme.get(text)!, mixed), `over ${ground}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("tokens.css", () => {
  it("draws the dark scheme by the data-theme mark, on screen only, with no .dark class", () => {
    expect(code).toMatch(
      /@custom-variant dark \{\s*@media screen \{\s*&:where\(\[data-theme="dark"\], \[data-theme="dark"\] \*\) \{\s*@slot;/,
    );
    expect(code).toMatch(/:root:where\(\[data-theme="dark"\]\) \{\s*color-scheme: dark;/);
    expect(code).not.toContain("prefers-color-scheme");
    expect(code).not.toContain(".dark");
  });

  it("loads no Tailwind base reset, so the screens keep their look", () => {
    expect(code).not.toMatch(/@import "tailwindcss"|tailwindcss\/preflight/);
  });
});
