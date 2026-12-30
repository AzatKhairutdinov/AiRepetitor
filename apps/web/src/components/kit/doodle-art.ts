// The pen doodles of the working screens (ADR 0076), of the entry (ADR 0079) and of the start page,
// with the pen frames of that page: a port of the drawing code of the designs. One seed always gives
// one drawing, so the order of the calls of `random` is part of the drawing. The drawings stand on
// the squares of the sheet and take the colour of the text round them.

/** A square of the sheet, in px. */
export const U = 24;

/** A doodle with the box it takes: its place in px from the top left corner of its space. */
export interface Doodle {
  x: number;
  y: number;
  width: number;
  height: number;
  /** What stands inside the box, as SVG. */
  art: string;
}

type Point = readonly [x: number, y: number];

let state = 1;
const seed = (n: number) => {
  state = (n * 48271 + 11) % 2147483647 || 1;
};
const random = () => (state = (state * 16807) % 2147483647) / 2147483647;
const jitter = (a: number) => (random() - 0.5) * 2 * a;
const pick = <T>(all: readonly T[]) => all[Math.floor(random() * all.length)]!;
const fixed = (n: number) => n.toFixed(1);
const at = ([x, y]: Point) => `${fixed(x)} ${fixed(y)}`;

/** The slow shake of a hand along a line. */
const wobble = (amp: number) => {
  const a = random() * 6.3;
  const b = random() * 6.3;
  const k = 0.035 + random() * 0.02;
  const m = 0.09 + random() * 0.04;
  return (s: number) => amp * (Math.sin(s * k + a) * 0.7 + Math.sin(s * m + b) * 0.3);
};

/** The path through points that rounds off each of them but the two ends. */
export const smooth = (p: readonly Point[]) => {
  let d = `M${at(p[0]!)}`;
  for (let i = 1; i < p.length - 1; i++) {
    const [x, y] = p[i]!;
    const [nextX, nextY] = p[i + 1]!;
    d += `Q${at([x, y])} ${at([(x + nextX) / 2, (y + nextY) / 2])}`;
  }
  return `${d}L${at(p.at(-1)!)}`;
};

const path = (p: readonly Point[], w = 1.4, opacity = 1) =>
  `<path d="${smooth(p)}" fill="none" stroke="currentColor" stroke-width="${fixed(w)}" stroke-linecap="round" stroke-linejoin="round" opacity="${opacity}"/>`;

const shaky = (p: readonly Point[], amp: number): Point[] => {
  const x = wobble(amp);
  const y = wobble(amp);
  let s = 0;
  return p.map((q, i) => {
    if (i) s += Math.hypot(q[0] - p[i - 1]![0], q[1] - p[i - 1]![1]);
    return [q[0] + x(s), q[1] + y(s)];
  });
};

/** A curve: its points come close, and the pressure changes a little. */
const curve = (points: readonly Point[], w = 1.4, amp = 1.1) => {
  const p = shaky(points, amp);
  const n = Math.max(1, Math.round(p.length / 46));
  const length = Math.ceil(p.length / n);
  let out = "";
  for (let i = 0; i < n; i++)
    out += path(p.slice(i * length, (i + 1) * length + 2), w * (0.85 + random() * 0.35));
  return out;
};

/** A straight line by hand: it runs a little past its ends. */
const side = (a: Point, b: Point, w = 1.4, over = 2.5) => {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const u = [(b[0] - a[0]) / length, (b[1] - a[1]) / length] as const;
  const s = random() * over;
  const e = random() * over;
  const n = Math.max(3, Math.round(length / 9));
  const bow = jitter(Math.min(2.2, length * 0.025));
  const points = Array.from({ length: n + 1 }, (_, i): Point => {
    const t = i / n;
    const q = -s + (length + s + e) * t;
    const k = Math.sin(t * 3.14) * bow;
    return [a[0] + u[0] * q - u[1] * k + jitter(0.35), a[1] + u[1] * q + u[0] * k + jitter(0.35)];
  });
  return path(shaky(points, 0.6), w * (0.9 + random() * 0.25));
};

const poly = (p: readonly Point[], w = 1.4, twice = 0.45) =>
  p
    .map((a, i) => {
      const b = p[(i + 1) % p.length]!;
      const near = (c: Point): Point => [c[0] + jitter(1.1), c[1] + jitter(1.1)];
      const once = side(near(a), near(b), w);
      return once + (random() < twice ? side(near(a), near(b), w * 0.65) : "");
    })
    .join("");

/** The hatching inside a shape; the ends of its strokes are uneven. */
const hatch = (p: readonly Point[], angle = -45, gap = 4, w = 1) => {
  const t = (angle * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  const q = p.map(([x, y]): Point => [x * c + y * s, -x * s + y * c]);
  const ys = q.map((a) => a[1]);
  const back = (x: number, y: number): Point => [x * c - y * s, x * s + y * c];
  let out = "";
  for (
    let y = Math.min(...ys) + gap * 0.4;
    y < Math.max(...ys);
    y += gap * (0.7 + random() * 0.6)
  ) {
    const xs: number[] = [];
    q.forEach((a, i) => {
      const b = q[(i + 1) % q.length]!;
      if (a[1] > y !== b[1] > y) xs.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
    });
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const from = xs[i]! + jitter(1.3);
      const to = xs[i + 1]! + jitter(1.3);
      if (to - from < 2) continue;
      const middle = (from + to) / 2;
      const v = y + jitter(1.2);
      out += path(
        [back(from, y + jitter(0.7)), back(middle, v), back(to, y + jitter(0.7))],
        w * (0.8 + random() * 0.45),
        0.85,
      );
    }
  }
  return out;
};

const square = (x: number, y: number, a: number): Point[] => [
  [x, y],
  [x + a, y],
  [x + a, y + a],
  [x, y + a],
];

const ANGLES: Record<string, number> = { "/": -45, "\\": 45, "-": 0, "|": 90 };

/** A hatched square of the sheet; its strokes stay 2 px inside it. */
const cell = (ch: string, x: number, y: number) => {
  const inner = square(x + 2, y + 2, U - 4);
  if (ch === "x") return hatch(inner, -45, 5) + hatch(inner, 45, 5);
  return hatch(inner, ANGLES[ch]! + jitter(5), 3.7);
};

/** How a patch or a column of squares is hatched; the seed picks one. */
const WEAVES: readonly ((x: number, y: number) => string)[] = [
  (x, y) => ((x + y) % 2 ? "\\" : "/"),
  (x, y) => ((x + y) % 2 ? "|" : "-"),
  (x) => (x % 2 ? "\\" : "/"),
  (x, y) => ((x + y) % 2 ? " " : y % 2 ? "\\" : "/"),
];

const heart = (cx: number, cy: number, s: number, k = 1) => {
  const a = jitter(0.12);
  const b = 0.94 + random() * 0.12;
  return Array.from({ length: 44 }, (_, i): Point => {
    const t = (i / 43) * 6.45 + 3.1;
    const x = 16 * Math.sin(t) ** 3 * b;
    const y = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
    return [
      cx + ((x * Math.cos(a) - y * Math.sin(a)) * s * k) / 16,
      cy + ((x * Math.sin(a) + y * Math.cos(a)) * s * k) / 16,
    ];
  });
};

const bolt = (x: number, y: number, h: number) => {
  const s = h / 40;
  const corners: readonly Point[] = [
    [13, 0],
    [2, 21],
    [10, 20],
    [5, 40],
    [22, 14],
    [13, 15],
    [20, 0],
  ];
  return corners.map(([a, b]): Point => [x + a * s + jitter(1), y + b * s + jitter(1)]);
};

/** A line of `n` squares, turn by turn: each turn has its own width, height and slant. */
const walk = (n: number, step: number, turn: (out: Point[], x: number, s: number) => void) => {
  const out: Point[] = [];
  for (let x = 6; x < n * U - 10;) {
    const s = step * (0.72 + random() * 0.6);
    turn(out, x, s);
    x += s;
  }
  return out;
};

/** The lines of loops, waves and scales, `n` squares long, and their height in squares. */
const LINES = {
  wave: {
    height: 1,
    draw: (n: number) =>
      curve(
        walk(n, 20, (out, x, s) => {
          const h = 4 + random() * 4.5;
          for (let i = 0; i < 10; i++)
            out.push([x + (s * i) / 10, 12 + Math.sin((i / 10) * 6.283) * h]);
        }),
        1.4,
        1,
      ),
  },
  loops: {
    height: 1.5,
    draw: (n: number) => {
      let y0 = 20;
      return curve(
        walk(n, 13, (out, x, s) => {
          const h = 7 + random() * 7;
          const w = s * 0.5 + 3 + random() * 3;
          const k = jitter(3);
          y0 += (20 - y0) * 0.4 + jitter(1.8);
          for (let i = 0; i < 14; i++) {
            const t = (i / 14) * 6.283;
            out.push([
              x + (s * i) / 14 + Math.sin(t) * w + (1 - Math.cos(t)) * k * 0.5,
              y0 + 7 - (1 - Math.cos(t)) * h,
            ]);
          }
        }),
        1.4,
        0.8,
      );
    },
  },
  bursts: {
    height: 2,
    draw: (n: number) => {
      let turn = 0;
      return curve(
        walk(n - 0.6, 17, (out, x, s) => {
          const big = turn++ % 3 === 0;
          const h = (big ? 16 : 6) + random() * 4;
          const w = (big ? 7 : 5) + random() * 2;
          for (let i = 0; i < 16; i++) {
            const t = (i / 16) * 6.283;
            out.push([
              x + (s * i) / 16 + Math.sin(t) * w + (1 - Math.cos(t)) * 2,
              39 + jitter(0.4) - (1 - Math.cos(t)) * h,
            ]);
          }
        }),
        1.4,
        0.8,
      );
    },
  },
  zigzag: {
    height: 1.5,
    draw: (n: number) => {
      let up = false;
      const p = walk(n, 8, (out, x) => {
        up = !up;
        out.push([x + jitter(1.5), up ? 5 + random() * 7 : 24 + random() * 8]);
      });
      return p
        .slice(1)
        .map((q, i) => side(p[i]!, q, 1.4, 1))
        .join("");
    },
  },
  scales: {
    height: 2,
    draw: (n: number) => {
      let out = "";
      for (let k = 0; k < 2; k++)
        for (let x = 6 + k * 11; x < n * U - 24; x += 22 + jitter(1.2)) {
          const w = 11 + jitter(0.8);
          const h = 15 + jitter(3);
          out += curve(
            Array.from({ length: 14 }, (_, i): Point => {
              const t = (i / 13) * 3.14;
              return [x + w - Math.cos(t) * w, 6 + k * 17 + Math.sin(t) * h];
            }),
            1.3,
            0.6,
          );
        }
      return out;
    },
  },
};

const star = () => {
  const p = [0, 2, 4, 1, 3].map((i): Point => [
    24 + Math.sin(i * 1.2566) * 21 + jitter(1.6),
    26 - Math.cos(i * 1.2566) * 21 + jitter(1.6),
  ]);
  return poly(p, 1.4, 0.3);
};

const hatchedHeart = () => {
  const p = heart(36, 34, 29);
  return (
    curve(p, 1.5, 1) +
    curve(heart(36, 34, 29, 0.97), 0.9, 1.6) +
    hatch(
      p.filter((q) => q[0] > 30),
      -50,
      4,
    )
  );
};

const lightning = () => {
  const p = bolt(5, 3, 65);
  return poly(p, 1.6, 0.6) + hatch(p, -25, 3.4);
};

const flower = () => {
  const k = 5 + Math.round(random());
  const a = random() * 6;
  const petals = Array.from({ length: 120 }, (_, i): Point => {
    const t = (i / 119) * 6.4;
    const q = 17 + 15 * Math.abs(Math.sin((t * k) / 2 + a)) ** 0.7;
    return [36 + Math.cos(t) * q, 36 + Math.sin(t) * q];
  });
  const outer = curve(petals, 1.4, 1.2);
  const heartOfIt = Array.from({ length: 44 }, (_, i): Point => {
    const t = (i / 43) * 18;
    return [36 + Math.cos(t) * t * 0.42, 36 + Math.sin(t) * t * 0.42];
  });
  return outer + curve(heartOfIt, 1.2, 0.5);
};

const crystal = () => {
  const A: Point = [14, 8];
  const B: Point = [58, 8];
  const C: Point = [68, 26];
  const D: Point = [36, 67];
  const E: Point = [4, 26];
  const F: Point = [24, 26];
  const G: Point = [48, 26];
  return (
    hatch([G, C, D], -60, 3.4) +
    hatch([A, E, F], 20, 4) +
    poly([A, B, C, D, E], 1.5, 0.35) +
    side(E, C) +
    side(A, F) +
    side(F, [36, 8]) +
    side([36, 8], G) +
    side(G, B) +
    side(F, D) +
    side(G, D)
  );
};

const tangle = () => {
  const p: Point[] = [];
  const a = random() * 6;
  let A = 17;
  let B = 11;
  let z = random() * 3;
  let cx = 24;
  let cy = 24;
  for (let i = 0; i < 9; i++) {
    const nextA = 11 + random() * 9;
    const nextB = 6 + random() * 9;
    const nextZ = z + 0.35 + random() * 0.5;
    const x = 24 + jitter(3);
    const y = 24 + jitter(3);
    for (let k = 0; k < 18; k++) {
      const t = k / 18;
      const q = a + t * 6.283;
      const mix = (from: number, to: number) => from + (to - from) * t;
      const turn = mix(z, nextZ);
      p.push([
        mix(cx, x) +
          Math.cos(q) * mix(A, nextA) * Math.cos(turn) -
          Math.sin(q) * mix(B, nextB) * Math.sin(turn),
        mix(cy, y) +
          Math.cos(q) * mix(A, nextA) * Math.sin(turn) +
          Math.sin(q) * mix(B, nextB) * Math.cos(turn),
      ]);
    }
    A = nextA;
    B = nextB;
    z = nextZ;
    cx = x;
    cy = y;
  }
  return curve(p, 1.1, 0.8);
};

const spiral = () => {
  const turns = 4 + random() * 1.4;
  const k = 0.85 + random() * 0.2;
  const phase = random() * 6;
  return curve(
    Array.from({ length: 130 }, (_, i): Point => {
      const t = i / 129;
      const q = 43 * t ** (0.85 + random() * 0.02) * (1 + 0.05 * Math.sin(t * 19 + phase));
      const turn = t * turns * 6.283 + phase;
      return [48 + Math.cos(turn) * q, 48 + Math.sin(turn) * q * k];
    }),
    1.4,
    1,
  );
};

const smallHeart = () => {
  const p = heart(24, 23, 17);
  return curve(p, 1.4, 0.8) + (random() < 0.6 ? hatch(p, -45 + jitter(12), 3.6) : "");
};

const snail = () => {
  const phase = random() * 6;
  const turns = 2.6 + random() * 0.6;
  return curve(
    Array.from({ length: 70 }, (_, i): Point => {
      const t = i / 69;
      const q = 20 * t ** 0.8;
      const turn = t * turns * 6.283 + phase;
      return [24 + Math.cos(turn) * q, 24 + Math.sin(turn) * q * 0.92];
    }),
    1.4,
    0.8,
  );
};

const diamond = () => {
  const p: Point[] = [
    [24, 4],
    [43, 24],
    [24, 44],
    [5, 24],
  ];
  const inner = p.map(([x, y]): Point => [24 + (x - 24) * 0.5, 24 + (y - 24) * 0.5]);
  return poly(p, 1.4, 0.4) + hatch(inner, jitter(80), 3.2) + poly(inner, 1.3, 0.2);
};

const bloom = () => {
  const a = random() * 6;
  const petals = Array.from({ length: 90 }, (_, i): Point => {
    const t = (i / 89) * 6.5;
    const q = 10 + 11 * Math.abs(Math.sin(t * 2.5 + a)) ** 0.7;
    return [24 + Math.cos(t) * q, 24 + Math.sin(t) * q];
  });
  const outer = curve(petals, 1.4, 0.8);
  const eye = Array.from({ length: 20 }, (_, i): Point => {
    const t = (i / 19) * 7;
    return [24 + Math.cos(t) * 3.5, 24 + Math.sin(t) * 3.5];
  });
  return outer + curve(eye, 1.3, 0.3);
};

const group = (x: number, y: number, art: string) =>
  `<g transform="translate(${x} ${y})">${art}</g>`;

/**
 * The margin of a working screen, `h` squares tall: two doodles 2 squares wide, or with `w` = 1 three
 * hatched squares for a narrow window.
 */
export function quiet(h: number, s = 1, w = 2): Doodle[] {
  seed(s * 6271 + h);
  const weave = WEAVES[s % 3]!;
  const shade = (n: number) =>
    Array.from({ length: n }, (_, y) =>
      [0, 1]
        .slice(0, w)
        .map((x) => (w > 1 && random() < 0.35 ? "" : cell(weave(x, y), x * U, y * U)))
        .join(""),
    ).join("");
  const doodle = (row: number, rows: number, art: string): Doodle => ({
    x: 0,
    y: row * U,
    width: w * U,
    height: rows * U,
    art,
  });
  if (w === 1) return [doodle(Math.floor(h * (0.3 + random() * 0.4)), 3, shade(3))];

  const figure = (rows: number, draw: () => string) => ({ rows, draw });
  const figures = [
    figure(2, star),
    figure(3, lightning),
    figure(2, tangle),
    figure(5, () => `<g transform="translate(43 0) rotate(90)">${LINES.loops.draw(5)}</g>`),
    figure(4, () => shade(4)),
  ];
  const first = figures.splice(s % 5, 1)[0]!;
  const second = pick(figures);
  const upper = Math.floor(h * (0.14 + random() * 0.2));
  const one = doodle(upper, first.rows, first.draw());
  const lower = Math.floor(h * (0.6 + random() * 0.16));
  return [one, doodle(lower, second.rows, second.draw())];
}

/** A patch of hatched squares with a ragged left edge, or with `both` edges ragged. */
const patch = (w: number, h: number, s: number, both = false) => {
  const weave = WEAVES[s % 4]!;
  const rows: string[] = [];
  let left = 0;
  let right = w;
  for (let y = 0; y < h; y++) {
    let row = "";
    for (let x = 0; x < w; x++)
      row +=
        x < left || x >= right ? " " : random() < 0.07 && weave(x, y) !== " " ? "x" : weave(x, y);
    rows.push(row);
    if (both) {
      left += random() < 0.3 ? 1 : 0;
      right -= random() < 0.45 ? 1 : 0;
    } else left += random() < 0.35 ? 0 : random() < 0.7 ? 1 : 2;
  }
  return rows;
};

/** The squares of a patch; a space leaves its square empty. */
const cells = (rows: readonly string[]) =>
  rows
    .map((row, y) => [...row].map((ch, x) => (ch === " " ? "" : cell(ch, x * U, y * U))).join(""))
    .join("");

/**
 * The empty foot of a sheet, e.g. on a break: a patch in the corner, a line and a figure. It takes 16
 * by 6 squares. `shift` moves the line to the right, for a sheet that cuts off the left of the
 * drawing.
 */
export function corner(s = 1, shift = 0): Doodle {
  seed(s * 5477);
  const rows = patch(7, 5, s).reverse();
  const line = LINES[pick(["wave", "loops", "bursts", "zigzag", "scales"] as const)];
  const figure = pick([star, hatchedHeart, lightning, flower, crystal, tangle, spiral]);
  const patchArt = group(9 * U, U, cells(rows));
  const lineArt = group(shift, (6 - Math.ceil(line.height)) * U, line.draw(5));
  const top = Math.floor(random() * 2) * U;
  return {
    x: 0,
    y: 0,
    width: 16 * U,
    height: 6 * U,
    art: patchArt + lineArt + group(6 * U, top, figure()),
  };
}

/**
 * The hatched patch at the top right of the first screen of the start page: 7 by 5 squares of the
 * sheet, with a ragged left edge.
 */
export function startPatch(s: number): Doodle {
  const [width, height] = [7, 5];
  // The design gives its strip 15 squares, and the number is a part of the seed.
  seed(s * 7919 + 15);
  return { x: 0, y: 0, width: width * U, height: height * U, art: cells(patch(width, height, s)) };
}

/** A long line of the pen from one point to another: it wavers in slow bends. */
const bent = ([x1, y1]: Point, [x2, y2]: Point) => {
  const length = Math.hypot(x2 - x1, y2 - y1);
  const n = Math.max(2, Math.round(length / 170));
  const p = Array.from({ length: n + 1 }, (_, i): Point => {
    const t = i / n;
    const off = jitter(2) / length;
    return [x1 + (x2 - x1) * t - (y2 - y1) * off, y1 + (y2 - y1) * t + (x2 - x1) * off];
  });
  let d = `M${at(p[0]!)}`;
  for (let i = 1; i < p.length; i++) {
    const from = p[i - 1]!;
    const to = p[i]!;
    const before = p[i - 2] ?? from;
    const after = p[i + 1] ?? to;
    const out: Point = [from[0] + (to[0] - before[0]) / 6, from[1] + (to[1] - before[1]) / 6];
    const into: Point = [to[0] - (after[0] - from[0]) / 6, to[1] - (after[1] - from[1]) / 6];
    d += `C${at(out)} ${at(into)} ${at(to)}`;
  }
  return d;
};

/**
 * The frame round a box `width` by `height`: the paths of its top, right, bottom and left stroke.
 * Each stroke runs past both corners.
 */
export function penFrame(width: number, height: number, s: number): string[] {
  seed(s * 7919);
  const over = () => 3 + random() * 6;
  return [
    bent([-over(), random() * 4], [width + over(), -random() * 3]),
    bent([width + random() * 3, -over()], [width - random() * 3, height + over()]),
    bent([width + over(), height - random() * 3], [-over(), height + random() * 3]),
    bent([-random() * 3, height + over()], [random() * 3, -over()]),
  ];
}

/** The one line of the pen over a block in a narrow window, `width` long. */
export function penLine(width: number, s: number): string {
  seed(s * 7919);
  return bent([0, 2 + random() * 3], [width, 2 + random() * 3]);
}

/**
 * The strip at the left of a sheet of the entry, 2 squares wide and 22 tall: a patch of hatched
 * squares, a column of loops and three small figures, with an empty square between two of them. A
 * doodle that finds no room is left out.
 */
export function compose(s = 1): Doodle[] {
  const [width, height] = [2, 22];
  seed(s * 7919 + width);
  const rows = patch(width, 4, s, true);
  /** The rows of squares that a doodle takes. */
  const taken = new Set<number>();
  rows.forEach((row, y) => {
    if (row.trim()) taken.add(y + 1);
  });
  const box = (row: number, tall: number, art: string): Doodle => ({
    x: 0,
    y: row * U,
    width: width * U,
    height: tall * U,
    art,
  });
  const doodles = [box(1, rows.length, cells(rows))];
  const put = (tall: number, draw: () => string) => {
    for (let i = 0; i < 260; i++) {
      // The design picks a column too; a doodle is as wide as the strip.
      random();
      const row = Math.floor(random() * (height - tall + 1));
      if (Array.from({ length: tall + 2 }, (_, k) => row - 1 + k).some((y) => taken.has(y)))
        continue;
      for (let y = row; y < row + tall; y++) taken.add(y);
      doodles.push(box(row, tall, draw()));
      return;
    }
  };
  const figures = [
    { tall: 2, draw: smallHeart },
    { tall: 2, draw: snail },
    { tall: 2, draw: diamond },
    { tall: 2, draw: bloom },
    { tall: 2, draw: star },
    { tall: 3, draw: lightning },
    { tall: 2, draw: tangle },
  ];
  // No figure comes twice.
  const figure = () => {
    const [next] = figures.splice(Math.floor(random() * figures.length), 1);
    put(next!.tall, next!.draw);
  };
  figure();
  put(6, () => `<g transform="translate(43 0) rotate(90)">${LINES.loops.draw(5)}</g>`);
  figure();
  figure();
  return doodles;
}

/**
 * The squares of a sheet that waits, row by row: 14 rows of up to `columns` squares, with an uneven
 * right edge. Each square is a doodle of its own, so they can come one after another.
 */
export function hatching(s: number, columns: number): Doodle[] {
  seed(s * 31 + 7);
  const weave = WEAVES[[1, 0, 2][s % 3]!]!;
  const squares: { x: number; y: number; ch: string }[] = [];
  for (let y = 0; y < 14; y++) {
    const end = columns - Math.floor(random() * 3);
    for (let x = 0; x < end; x++) squares.push({ x, y, ch: random() < 0.06 ? "x" : weave(x, y) });
  }
  return squares.map(({ x, y, ch }) => {
    // Its own seed: a square looks the same in a narrow and in a wide sheet.
    seed(s * 977 + y * 41 + x + 1);
    return { x: x * U, y: y * U, width: U, height: U, art: cell(ch, 0, 0) };
  });
}

/** The number of the day of the device. */
export const today = (date = new Date()) =>
  Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 864e5) - 20000;

/** A stroke of a shape: its points, the ones where a segment ends, and if it closes on itself. */
interface Stroke {
  points: Point[];
  ends: Set<number>;
  closed: boolean;
}

/** The strokes of path data with the commands M, L, H, V, Q, T and Z, each also in small letters. */
const strokesOf = (d: string): Stroke[] => {
  const tokens = d.match(/[a-z]|-?\d*\.?\d+/gi) ?? [];
  const all: Stroke[] = [];
  let next = 0;
  let command = "";
  let [x, y] = [0, 0];
  let start: Point = [0, 0];
  let control: Point = [0, 0];
  let stroke: Stroke = { points: [], ends: new Set(), closed: false };
  const open = () => {
    stroke = { points: [[x, y]], ends: new Set(), closed: false };
    all.push(stroke);
  };
  const number = () => Number(tokens[next++]);
  /** `steps` points along a segment, which ends the place of the pen at `to`. */
  const run = (steps: number, to: Point, on: (t: number) => Point) => {
    for (let i = 1; i <= steps; i++) stroke.points.push(on(i / steps));
    stroke.ends.add(stroke.points.length - 1);
    [x, y] = to;
  };
  const line = (to: Point) => {
    const [fromX, fromY] = [x, y];
    const steps = Math.max(1, Math.round(Math.hypot(to[0] - x, to[1] - y) / 9));
    run(steps, to, (t) => [fromX + (to[0] - fromX) * t, fromY + (to[1] - fromY) * t]);
  };
  const quad = (by: Point, to: Point) => {
    const [fromX, fromY] = [x, y];
    const length = Math.hypot(by[0] - x, by[1] - y) + Math.hypot(to[0] - by[0], to[1] - by[1]);
    control = by;
    run(Math.max(4, Math.round(length / 7)), to, (t) => {
      const u = 1 - t;
      return [
        u * u * fromX + 2 * u * t * by[0] + t * t * to[0],
        u * u * fromY + 2 * u * t * by[1] + t * t * to[1],
      ];
    });
  };
  while (next < tokens.length) {
    if (/[a-z]/i.test(tokens[next]!)) command = tokens[next++]!;
    const relative = command === command.toLowerCase();
    const point = (): Point => {
      const [a, b] = [number(), number()];
      return relative ? [x + a, y + b] : [a, b];
    };
    const name = command.toUpperCase();
    if (name === "Q") quad(point(), point());
    else if (name === "T") quad([2 * x - control[0], 2 * y - control[1]], point());
    else {
      if (name === "M") {
        start = point();
        [x, y] = start;
        open();
        command = relative ? "l" : "L";
      } else if (name === "L") line(point());
      else if (name === "H") line([number() + (relative ? x : 0), y]);
      else if (name === "V") line([x, number() + (relative ? y : 0)]);
      else if (name === "Z") {
        line(start);
        stroke.closed = true;
        open();
      } else throw new Error(`The pen does not know the command ${command}`);
      control = [x, y];
    }
  }
  return all.filter((each) => each.points.length > 1);
};

/** How sharp the line through three points turns at the middle one, in radians. */
const turn = (a: Point, b: Point, c: Point) => {
  const angle = Math.abs(
    Math.atan2(b[1] - a[1], b[0] - a[0]) - Math.atan2(c[1] - b[1], c[0] - b[0]),
  );
  return Math.min(angle, 2 * Math.PI - angle);
};

/** A point a little past the end of a line that comes from `before`. */
const past = (end: Point, before: Point): Point => {
  const length = Math.hypot(end[0] - before[0], end[1] - before[1]) || 1;
  const over = random() * 1.8;
  return [
    end[0] + ((end[0] - before[0]) / length) * over,
    end[1] + ((end[1] - before[1]) / length) * over,
  ];
};

/** A number of a text, for a seed. */
const hash = (text: string) => {
  let n = 7;
  for (let i = 0; i < text.length; i++) n = (n * 31 + text.charCodeAt(i)) % 2147483647;
  return n;
};

/** The shapes drawn already: a drawing that moves asks for most of them again. */
const drawn = new Map<string, { line: string; fill: string }>();

/**
 * The shape of path data `d` by a shaky hand: `line` is one stroke of the pen that runs a little
 * past each sharp corner, and `fill` the outline under it, both as path data. One shape and `take`
 * always give one drawing; another `take` draws the same shape again, for a line that moves.
 */
export function handDrawn(d: string, take = 0): { line: string; fill: string } {
  const key = `${take}|${d}`;
  const known = drawn.get(key);
  if (known) return known;
  seed(hash(d) + take * 7717);
  let line = "";
  let fill = "";
  for (const { points, ends, closed } of strokesOf(d)) {
    const p = shaky(points, 1.2);
    fill += smooth(p) + (closed ? "Z" : "");
    let from = 0;
    for (let i = 1; i < p.length; i++) {
      const last = i === p.length - 1;
      // The pen stops at a sharp corner only, and starts the next side of it anew.
      if (!last && !(ends.has(i) && turn(points[i - 1]!, points[i]!, points[i + 1]!) > 0.6))
        continue;
      const piece = p.slice(from, i + 1);
      if (from > 0 || closed) piece.unshift(past(piece[0]!, piece[1]!));
      if (!last || closed) piece.push(past(piece.at(-1)!, piece.at(-2)!));
      line += smooth(piece);
      from = i;
    }
  }
  if (drawn.size > 1500) drawn.clear();
  drawn.set(key, { line, fill });
  return { line, fill };
}
