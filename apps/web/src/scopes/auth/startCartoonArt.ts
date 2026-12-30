/**
 * The cartoon of the first screen of the start page: a person in a lesson, the materials that pile
 * up in a tangle over their head, and the tangle that lies down as even lines in a notebook. One
 * picture is a function of the time only, so it can stand still at any moment. Everything is drawn
 * by the shaky hand of the pen, in a box from 0 100, 576 wide and 468 tall.
 */
import { handDrawn, smooth } from "@/components/kit/doodle-art.ts";
import darkSign from "@/components/kit/logo-dark.svg";
import lightSign from "@/components/kit/logo-main.svg";

/** The seconds the cartoon takes. */
export const CARTOON_END = 11.5;

/** The moment of the picture that shows at `t` seconds: the cartoon has 12 pictures a second. */
export const cartoonFrame = (t: number) => Math.round(t * 12) / 12;

const PAPER_CLASS = "fill-card";
const PALE_CLASS = "fill-secondary";
const BLUE_CLASS = "fill-primary";
const YELLOW_CLASS = "fill-action";
const MARKER_CLASS = "fill-marker";
// The sign of the app on the notebook, for each theme.
const LIGHT_SIGN_CLASS = "dark:hidden";
const DARK_SIGN_CLASS = "hidden dark:block";

type Point = [x: number, y: number];
type Arm = [shoulder: Point, elbow: Point, hand: Point];
/** A shape by the hand: its path data, and the classes of its fillings, the lowest first. */
type Pen = (d: string, ...fills: string[]) => string;

const clamp = (v: number) => Math.min(1, Math.max(0, v));
/** How far `t` has gone from `from` to `to`, from 0 to 1. */
const span = (t: number, from: number, to: number) => clamp((t - from) / (to - from));
const ease = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const f = (v: number) => v.toFixed(1);

/** A line of the pen as it is: as thick on the screen at every size of the drawing. */
const stroke = (d: string) =>
  `<path d="${d}" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`;

const box = (x: number, y: number, width: number, height: number) =>
  `M${f(x)} ${f(y)}h${f(width)}v${f(height)}h${f(-width)}z`;

/** A circle as twelve bends, so the hand can shake it. */
const ring = (x: number, y: number, r: number) => {
  const reach = r / Math.cos(Math.PI / 12);
  let d = `M${f(x)} ${f(y - r)}`;
  for (let i = 1; i <= 12; i++) {
    const end = (i / 12) * Math.PI * 2;
    const by = ((i - 0.5) / 12) * Math.PI * 2;
    d += `Q${f(x + reach * Math.sin(by))} ${f(y - reach * Math.cos(by))} ${f(x + r * Math.sin(end))} ${f(y - r * Math.cos(end))}`;
  }
  return d;
};

// The materials of a lesson, each round its own centre: a video, a file, a photo, a message, a
// recording and a sticky note.
const MATERIALS: readonly ((pen: Pen) => string)[] = [
  (pen) => pen(box(-26, -18, 52, 36), PAPER_CLASS) + pen("M-6-9v18l15-9z", BLUE_CLASS),
  (pen) =>
    pen("M-18-24h24l12 12v36h-36z", PAPER_CLASS) +
    pen("M6-24v12h12M-10 4h20M-10 12h14") +
    pen("M-10-6h10"),
  (pen) =>
    pen(box(-24, -20, 48, 40), PAPER_CLASS) +
    pen("M-22 14l14-18 10 11 7-7 13 14") +
    // The sun is too small for the hand to shake it.
    `<circle cx="11" cy="-9" r="4" class="${YELLOW_CLASS}" stroke="currentColor" stroke-width="1.4" vector-effect="non-scaling-stroke"/>`,
  (pen) => pen("M-24-18h48v30h-32l-10 10v-10h-6z", PALE_CLASS) + pen("M-14-8h28M-14 2h18"),
  (pen) => pen(ring(0, 0, 22), PAPER_CLASS) + pen("M-11-4v8M-4-11v22M4-7v14M11-3v6"),
  (pen) =>
    pen("M-18-22h36v44h-36z", PAPER_CLASS, MARKER_CLASS) + pen("M-10-10h20M-10 0h20M-10 10h11"),
];

// The six materials leave the laptop one after another.
const FIRST_FLIGHT = 1.5;
const NEXT_FLIGHT = 0.5;
const FLIGHT = 1.15;

/** The middle of the tangle over the head. */
const [TANGLE_X, TANGLE_Y] = [122, 186];

// Where the thread of the tangle lies down: six lines of writing in the open notebook, drawn a
// quarter larger than its own places. `ROWS` holds where each line starts in the thread.
const NOTEBOOK_SIZE = 1.25;
const route: Point[] = [];
const ROWS = [0];
for (const [x, y, width] of [
  [350, 444, 76],
  [350, 468, 82],
  [350, 492, 58],
  [458, 444, 72],
  [458, 468, 80],
  [458, 492, 64],
] as const) {
  const steps = Math.round(width / 0.78);
  for (let i = 0; i <= steps; i++) {
    const p = (width * i) / steps;
    const u = p * 0.62;
    const atX = x + p + Math.sin(u) * 2.6;
    const atY = y - 4 * Math.cos(u) * (0.7 + 0.3 * Math.sin(p * 0.27));
    route.push([564 - (556 - atX) * NOTEBOOK_SIZE, 140 + (atY - 378) * NOTEBOOK_SIZE]);
  }
  ROWS.push(route.length);
}

/** The same thread while it is a tangle: one point for each point of `route`. */
const ball = route.map((_, i): Point => {
  const u = i * 0.42;
  const turn = i * 0.071;
  const r = 58 * (0.52 + 0.3 * Math.sin(i * 0.37) + 0.18 * Math.sin(i * 0.113));
  const a = Math.cos(u) * r;
  const b = Math.sin(u) * r * (0.55 + 0.4 * Math.sin(i * 0.05));
  return [
    TANGLE_X + a * Math.cos(turn) - b * Math.sin(turn),
    TANGLE_Y + (a * Math.sin(turn) + b * Math.cos(turn)) * 0.9,
  ];
});

/** The thread: `got` of the six materials are in it, and `shift` shakes it with the head. */
const thread = (t: number, got: number, shift: number) => {
  const shown = Math.floor((route.length * got) / MATERIALS.length);
  if (shown <= 2) return "";
  const grown = 0.55 + (0.45 * got) / MATERIALS.length;
  // Each point goes from the tangle to its line, the first ones first. `laid` is how far it is.
  const laid: number[] = [];
  const points = ball.slice(0, shown).map(([x, y], i): Point => {
    const start = 6.7 + (i / route.length) * 2.6;
    const k = ease(span(t, start, start + 0.75));
    laid.push(k);
    return [
      mix(TANGLE_X + (x - TANGLE_X) * grown + shift, route[i]![0], k),
      mix(TANGLE_Y + (y - TANGLE_Y) * grown, route[i]![1], k) - Math.sin(Math.PI * k) * 50,
    ];
  });
  let out = "";
  for (let row = 0; row + 1 < ROWS.length; row++) {
    const from = ROWS[row]!;
    const next = ROWS[row + 1]!;
    let to = Math.min(next + 1, shown);
    // A line that lies down does not stay joined to the next one.
    if (to - 1 === next && laid[next]! > 0.97) to -= 1;
    if (to - from >= 2) out += stroke(smooth(points.slice(from, to)));
  }
  return out;
};

/** The notebook: it comes in closed, `open` turns its cover over. */
const notebook = (pen: Pen, come: number, open: number) => {
  const sheets = (k: number) =>
    pen(box(446 - 110 * k, 380, 110 * k, 152), PALE_CLASS) +
    pen(box(446 - 103 * k, 386, 103 * k, 140), PAPER_CLASS);
  const cover =
    pen(box(0, 380, 110, 152), PALE_CLASS) +
    pen(
      "M8 398L26 382M8 420L46 384M8 442L66 386M8 464L30 444M8 486L30 466M8 508L52 468M12 526L74 470M34 528L96 474M56 528L104 486M78 528L104 506M80 410L104 388M80 432L104 410M80 454L104 432",
    ) +
    `<image href="${lightSign}" x="23" y="409" width="64" height="64" class="${LIGHT_SIGN_CLASS}"/>` +
    `<image href="${darkSign}" x="23" y="409" width="64" height="64" class="${DARK_SIGN_CLASS}"/>`;
  // The cover turns over the spine: it gets narrow, then the left page comes out from behind it.
  const left =
    open < 0.5
      ? `<g transform="translate(446 0) scale(${Math.max(0.02, 1 - 2 * open).toFixed(2)} 1)">${cover}</g>`
      : sheets(2 * open - 1);
  const right =
    pen(box(446, 380, 110, 152), PALE_CLASS) + pen(box(446, 386, 103, 140), PAPER_CLASS);
  const x = 564 - 556 * NOTEBOOK_SIZE;
  const y = 140 - 378 * NOTEBOOK_SIZE;
  return `<g transform="translate(${f(x)} ${f(y)}) scale(${NOTEBOOK_SIZE})"><g opacity="${f(come)}" transform="translate(0 ${f(24 - 24 * come)})">${right}${left}</g></g>`;
};

/** An arm with three fingers at the hand. */
const arm = (pen: Pen, [shoulder, elbow, hand]: Arm) => {
  const [x, y] = hand;
  const length = Math.hypot(x - elbow[0], y - elbow[1]) || 1;
  const u = (x - elbow[0]) / length;
  const v = (y - elbow[1]) / length;
  let out = pen(`M${shoulder.map(f).join(" ")}L${elbow.map(f).join(" ")}L${f(x)} ${f(y)}`);
  for (const turn of [-0.7, -0.1, 0.5]) {
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    out += pen(`M${f(x)} ${f(y)}l${f((u * c - v * s) * 11)} ${f((u * s + v * c) * 11)}`);
  }
  return out;
};

/** Where an arm is between typing, holding the head by `shake` and waving by `joy`. */
const pose = (typing: Arm, holding: Arm, waving: Arm, shake: number, joy: number) =>
  typing.map(([x, y], i): Point => {
    const [holdX, holdY] = holding[i]!;
    const [waveX, waveY] = waving[i]!;
    return [mix(mix(x, holdX, shake), waveX, joy), mix(mix(y, holdY, shake), waveY, joy)];
  }) as Arm;

/** The head: its eyes and mouth tell how the lesson goes. */
const head = (pen: Pen, sad: boolean, glad: boolean) => {
  const eye = (x: number, y: number, r: number) =>
    pen(ring(x, y, r), PAPER_CLASS) +
    (sad
      ? pen(`M${x} ${y}q4-3 5 2t-7 5t-8-7t9-9t11 8`)
      : `<circle cx="${x + 4}" cy="${y + (glad ? -5 : 3)}" r="3.4" class="${BLUE_CLASS}"/>`);
  let mouth = pen("M126 332Q140 340 154 330");
  if (glad)
    mouth =
      pen("M120 326Q142 334 162 322Q158 344 140 343Q124 342 120 326Z", PAPER_CLASS) +
      pen("M126 333Q142 338 158 330");
  else if (sad)
    mouth =
      pen("M122 336L128 329L134 337L140 329L146 336L152 328L158 334") +
      pen("M118 288L136 282M150 280L166 286");
  return (
    pen("M82 306Q80 268 122 264Q168 262 172 302Q174 344 128 350Q84 348 82 306Z", PAPER_CLASS) +
    pen(
      "M84 296L70 274L90 280L82 252L102 268L104 238L120 262L132 236L138 262L158 244L154 270L172 264L166 288",
    ) +
    pen("M90 288L98 272M100 284L110 264M114 278L124 262M130 276L138 264M146 278L152 268") +
    pen("M84 310Q72 304 74 316Q76 326 86 322") +
    eye(130, 302, 14) +
    eye(156, 299, 13) +
    pen("M146 312Q156 318 148 322") +
    mouth
  );
};

/** The picture at `time` seconds, as what stands inside its `<svg>`. */
export function drawCartoon(time: number): string {
  const t = cartoonFrame(time);
  // Three pictures of the same shapes in turn make the lines of the hand move.
  const take = Math.floor(t * 7) % 3;
  const pen: Pen = (d, ...fills) => {
    const hand = handDrawn(d, take);
    return (
      fills.map((fill) => `<path d="${hand.fill}" class="${fill}"/>`).join("") + stroke(hand.line)
    );
  };

  const shake = span(t, 5, 5.4) * (1 - span(t, 6.5, 6.9));
  const sad = span(t, 3, 3.8) * (1 - span(t, 6.4, 6.8));
  const joy = span(t, 9.2, 9.7);
  const wob = shake * Math.sin(t * 26) * 12;
  // The hands move until the last picture, which stands.
  const moving = t < CARTOON_END - 0.1;
  const type = moving ? Math.sin(t * 15) * 4 * (1 - shake) : 0;
  const wave = moving ? joy * Math.sin(t * 9) * 7 : 0;

  // The chair, the table and the floor.
  let ink = pen("M56 372L62 550M58 470L126 474L122 550M52 374L60 368");
  ink += pen("M176 432L330 428M182 438L326 435M308 436L316 550M20 554L340 550M296 552L336 556");
  // The laptop.
  ink += pen("M200 428L262 426L288 382L234 385L206 424M240 391L279 389L259 419M212 421L252 419");
  // The legs, the shoes and the shirt with its hatching.
  ink += pen("M106 456L182 462L172 536M124 452L200 458L194 534");
  ink += pen("M160 550Q158 534 174 534Q184 536 190 550ZM182 550Q182 532 196 532Q212 538 218 550Z");
  ink += pen("M106 354L90 454L152 456L142 354ZM106 354Q124 366 142 354");
  ink += pen(
    "M104 380L126 366M100 398L142 372M98 416L144 388M96 434L148 404M96 450L150 420M114 454L152 436",
  );

  const left: Arm = [
    [108, 372],
    [138, 424],
    [196, 414 + type],
  ];
  ink += arm(
    pen,
    pose(
      left,
      [
        [108, 372],
        [56, 360],
        [80, 322],
      ],
      left,
      shake,
      joy,
    ),
  );
  const right = pose(
    [
      [142, 372],
      [164, 414],
      [214, 412 - type],
    ],
    [
      [142, 372],
      [196, 362],
      [174, 322],
    ],
    [
      [142, 372],
      [188, 366],
      [204 + wave, 318],
    ],
    shake,
    joy,
  );
  ink += arm(pen, right);
  // The pen in the hand that waves.
  if (joy > 0.5) {
    const [x, y] = right[2];
    ink += pen(
      `M${f(x - 4)} ${f(y + 20)}L${f(x + 14)} ${f(y - 34)}l9 3L${f(x + 5)} ${f(y + 22)}l-7 8z`,
      BLUE_CLASS,
    );
  }

  ink += `<g transform="rotate(${f(wob - joy * 4)} 124 352) translate(${f(wob * 0.4)} 0)">${head(pen, sad > 0.5, joy > 0.5)}</g>`;
  if (sad > 0.5 && shake < 0.3)
    ink += pen("M184 286q-6 10 0 12q6-2 0-12M192 262q-5 9 0 11q5-2 0-11");
  if (shake > 0.2)
    ink += pen(
      "M58 290L44 282M56 306L38 306M190 290L206 280M194 306L212 306M66 270L56 256M182 268L194 254",
    );

  // The lesson goes: a bubble with the words of the tutor over the laptop.
  const talk = span(t, 0.3, 0.6) * (1 - span(t, 1.7, 2));
  if (talk > 0) {
    const bubble = pen(
      "M226 292Q222 272 284 272Q344 274 342 300Q340 326 290 326L274 350L272 325Q226 322 226 292Z",
      PAPER_CLASS,
    );
    const words =
      talk > 0.5 ? pen("M250 292q6-10 11 0t11 0t11 0t11 0t11 0M256 309q6-9 11 0t11 0t11 0") : "";
    ink += `<g opacity="${f(talk)}">${bubble}</g>${words}`;
  }

  const come = ease(span(t, 5.6, 6.2));
  if (come > 0) ink += notebook(pen, come, ease(span(t, 6.2, 6.9)));

  // The materials fly from the laptop into the tangle over the head.
  let got = 0;
  MATERIALS.forEach((material, i) => {
    const start = FIRST_FLIGHT + i * NEXT_FLIGHT;
    got += ease(span(t, start + FLIGHT - 0.1, start + FLIGHT + 0.45));
    const k = span(t, start, start + FLIGHT);
    if (k <= 0 || k >= 1) return;
    const e = ease(k);
    const x = mix(276, TANGLE_X, e);
    const y = mix(376, TANGLE_Y, e) - Math.sin(Math.PI * e) * (90 + 18 * (i % 3));
    let size = 1;
    if (k < 0.25) size = k * 4;
    else if (k > 0.75) size = (1 - k) * 3 + 0.25;
    ink += `<g transform="translate(${f(x)} ${f(y)}) rotate(${f((i % 2 ? -1 : 1) * e * 28)}) scale(${size.toFixed(2)})">${material(pen)}</g>`;
  });

  return ink + thread(t, got, t < 6.6 ? wob * 0.9 : 0);
}
