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

/** `top` with its alpha, or with `alpha`, laid over the opaque channels `under`. */
function over(top: string, under: number[], alpha = parse(top).alpha): number[] {
  return srgb(top).map((c, i) => c * alpha + under[i] * (1 - alpha));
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

/** The hue (degrees) of an `oklch(L C H)` colour. */
const hueOf = (color: string) => Number(/^oklch\([\d.]+ [\d.]+ ([\d.]+)\)$/.exec(color)![1]);

/** How far two hues are apart on the colour wheel. */
const hueGap = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));

describe("light tokens", () => {
  it("take the colours of the «Светлое стекло» look", () => {
    const look: [string, string][] = [
      ["--surface", "#e9eff6"],
      ["--spot-1", "#b9d2ee"],
      ["--spot-2", "#f7e3b4"],
      ["--spot-3", "#c9daf0"],
      ["--sheet", "#fdfdfb"],
      ["--sheet-heading", "#23456b"],
      ["--grid", "#dfe8f0"],
      ["--margin-line", "#e7a0a0"],
      ["--ivory", "#fbf8f1"],
      ["--ivory-line", "#eae3d3"],
      ["--brand", "#1f4e8c"],
      ["--ink", "#1b2733"],
      ["--mute", "#566472"],
      ["--changed", "#b4462f"],
      ["--marker", "#ffefa3"],
    ];
    for (const [token, color] of look) expect(hex(light.get(token)!), token).toBe(color);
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
  for (const surface of ["--sheet", "--ivory"]) {
    for (const text of ["--ink", "--sheet-heading", "--changed"]) pairs.push([text, surface]);
  }
  pairs.push(["--ink", "--marker"]);
  pairs.push(["--surface", "--ink"], ["--on-changed", "--changed"], ["--on-brand", "--brand"]);

  it.each(pairs)("%s on %s reads with a contrast of 4.5 or more", (text, surface) => {
    expect(contrast(dark.get(text)!, dark.get(surface)!)).toBeGreaterThanOrEqual(4.5);
  });
});

// Each scheme with the worst that can lie under its glass: black for the light one, white for the dark.
const schemes: [string, Map<string, string>, number[]][] = [
  ["light", light, [0, 0, 0]],
  ["dark", dark, [1, 1, 1]],
];

/** The body of the block that opens with `head` and holds one `:root` rule. */
const rootIn = (head: string) => {
  const start = code.indexOf(`${head} {\n  :root {`);
  expect(start, head).toBeGreaterThanOrEqual(0);
  return code.slice(start, code.indexOf("}", start));
};

describe("glass", () => {
  it("is white at 58 % in the light scheme", () => {
    expect(light.get("--glass")).toBe("oklch(1 0 0 / 58%)");
  });

  it.each(schemes)(
    "keeps the text readable in the %s scheme, whatever is under it",
    (_, t, far) => {
      expect(contrast(t.get("--ink")!, over(t.get("--glass")!, far))).toBeGreaterThanOrEqual(4.5);
    },
  );

  it.each(schemes)("takes blue text on the strong layer in the %s scheme", (_, t, far) => {
    const strong = over(t.get("--glass-strong")!, over(t.get("--glass")!, far));
    expect(contrast(t.get("--brand")!, strong)).toBeGreaterThanOrEqual(4.5);
    const seen = (1 - parse(t.get("--glass")!).alpha) * (1 - parse(t.get("--glass-strong")!).alpha);
    expect(1 - seen).toBeGreaterThanOrEqual(0.85);
  });

  it("gives grey text the main text colour", () => {
    expect(code).toMatch(/@utility glass-text \{\s*--muted-foreground: var\(--foreground\);/);
  });

  it.each([
    "@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))",
    "@media (prefers-reduced-transparency: reduce)",
  ])("turns solid under %s", (head) => {
    expect(rootIn(head)).toContain("--glass: var(--card-surface);");
    expect(rootIn(head)).toContain("--glass-strong: var(--card-surface);");
  });

  it("is not drawn on paper", () => {
    for (const token of ["--glass", "--glass-strong", "--glass-line", "--glass-shade"]) {
      expect(rootIn("@media print")).toContain(`${token}: transparent;`);
    }
  });
});

describe("the page background", () => {
  it("is a fixed layer on screen only, drawn with no filter", () => {
    expect(code).toMatch(
      /@media screen \{\s*body \{[^}]*\}\s*body::before \{[^}]*position: fixed;/,
    );
    expect(code).not.toMatch(/background-attachment|(?<![-\w])filter:/);
  });

  it("has no margin from the browser, so the glass header reaches its edges", () => {
    expect(code).toMatch(/@media screen \{\s*body \{\s*margin: 0;/);
  });

  it.each(schemes)("leaves grey text readable in the middle of each spot, %s scheme", (_, t) => {
    const spots = [...code.matchAll(/var\((--spot-\d)\) (\d+)%, transparent/g)];
    expect(spots).toHaveLength(3);
    for (const [, spot, share] of spots) {
      const mix = over(t.get(spot)!, srgb(t.get("--surface")!), Number(share) / 100);
      expect(contrast(t.get("--mute")!, mix), spot).toBeGreaterThanOrEqual(4.5);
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
