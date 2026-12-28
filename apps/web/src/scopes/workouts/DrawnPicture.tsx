// A drawing of «Выберите картинку» on the squared sheet. The stored file is a JPEG: ink lines and a
// pale shade on white. The browser splits it into three masks (the paper inside the drawing, the
// shade and the lines) and paints each with a token, so the drawing follows the theme with no
// reload. The white that touches the edge is left out: the squares of the sheet show there.
import { Fragment, useEffect, useEffectEvent, useId, useState } from "react";

/** The side of the square a drawing is read at, in pixels: the size the picture service draws. */
const SIDE = 512;
/**
 * Lightness, 0 to 255. A pixel darker than `from` starts to be a line, or a shade; at `full` it is
 * one. A pixel paler than the `from` of the shade is white.
 */
const LINE = { from: 190, full: 110 };
const SHADE = { from: 245, full: 225 };

/** The layers of a drawing from the bottom, each with the token that paints it. */
const LAYER_CLASSES = { paper: "fill-card", shade: "fill-picture-shade", line: "fill-primary" };

type Layer = keyof typeof LAYER_CLASSES;

/** How much of a pixel this lightness covers, from 0 to 255. */
const cover = (light: number, { from, full }: typeof LINE) =>
  Math.round(255 * Math.min(1, Math.max(0, (from - light) / (from - full))));

/** Each pixel takes the largest (`Math.max`) or the smallest of the 3 × 3 pixels round it. */
function spread(values: Uint8Array, pick: (a: number, b: number) => number) {
  const rows = values.map((value, i) => {
    const x = i % SIDE;
    const left = x > 0 ? values[i - 1]! : value;
    return pick(pick(left, value), x < SIDE - 1 ? values[i + 1]! : value);
  });
  return rows.map((value, i) =>
    pick(pick(rows[i - SIDE] ?? value, value), rows[i + SIDE] ?? value),
  );
}

/** The white that touches the edge: a flood from the border that a line or a shade stops. */
function outside(line: Uint8Array, shade: Uint8Array) {
  const reached = new Uint8Array(SIDE * SIDE);
  const stack: number[] = [];
  const reach = (i: number) => {
    if (reached[i] || line[i]! >= 128 || shade[i]! >= 128) return;
    reached[i] = 1;
    stack.push(i);
  };
  for (let i = 0; i < SIDE; i++) {
    [i, SIDE * (SIDE - 1) + i, SIDE * i, SIDE * i + SIDE - 1].forEach(reach);
  }
  for (let i = stack.pop(); i !== undefined; i = stack.pop()) {
    if (i % SIDE > 0) reach(i - 1);
    if (i % SIDE < SIDE - 1) reach(i + 1);
    if (i >= SIDE) reach(i - SIDE);
    if (i < SIDE * (SIDE - 1)) reach(i + SIDE);
  }
  return reached;
}

/** How opaque each layer is at each pixel, from the red, green, blue and opacity of the pixels. */
function split(rgba: Uint8ClampedArray): Record<Layer, Uint8Array> {
  // A see-through pixel stands on white.
  const light = new Uint8Array(SIDE * SIDE).map((_, i) => {
    const [red, green, blue] = [rgba[4 * i]!, rgba[4 * i + 1]!, rgba[4 * i + 2]!];
    const ink = 255 - (0.2126 * red + 0.7152 * green + 0.0722 * blue);
    return Math.round(255 - (rgba[4 * i + 3]! / 255) * ink);
  });
  // 1 px wider on each side: the soft edge moves out with the line.
  const line = spread(
    light.map((l) => cover(l, LINE)),
    Math.max,
  );
  // A shade is an area. The soft edge of a line is as pale as a shade, but only a pixel or two wide:
  // the smallest and then the largest of the 3 × 3 pixels drop it, so no pale ring stays round a line.
  const pale = light.map((l) => Number(cover(l, LINE) === 0 && cover(l, SHADE) >= 128));
  // A shade area and 1 px round it, where its soft edge and the line over it are.
  const near = spread(spread(spread(pale, Math.min), Math.max), Math.max);
  const shade = light.map((l, i) => (near[i] ? cover(l, SHADE) : 0));
  const out = outside(line, shade);
  return { paper: out.map((o) => (o ? 0 : 255)), shade, line };
}

/** A square canvas of `SIDE` pixels. */
function canvas() {
  const element = document.createElement("canvas");
  element.width = element.height = SIDE;
  return [element, element.getContext("2d", { willReadFrequently: true })!] as const;
}

/** An image for an SVG mask: white, as opaque as `alpha` says. */
function maskImage(alpha: Uint8Array) {
  const [element, context] = canvas();
  const pixels = context.createImageData(SIDE, SIDE);
  pixels.data.fill(255);
  alpha.forEach((a, i) => {
    pixels.data[4 * i + 3] = a;
  });
  context.putImageData(pixels, 0, 0);
  return element.toDataURL();
}

/** The masks of the drawing at `url`. Fails when the file cannot be loaded or read. */
async function read(url: string): Promise<Record<Layer, string>> {
  const image = new Image();
  image.src = url;
  await image.decode();
  const [, context] = canvas();
  const scale = SIDE / Math.max(image.naturalWidth, image.naturalHeight);
  const width = image.naturalWidth * scale;
  const height = image.naturalHeight * scale;
  context.drawImage(image, (SIDE - width) / 2, (SIDE - height) / 2, width, height);
  const { paper, shade, line } = split(context.getImageData(0, 0, SIDE, SIDE).data);
  return { paper: maskImage(paper), shade: maskImage(shade), line: maskImage(line) };
}

/** The drawing at `url` in the colours of the theme. Its square stays empty while the file is read. */
export function DrawnPicture({ url, onBroken }: { url: string; onBroken?: () => void }) {
  const id = useId();
  const [masks, setMasks] = useState<Record<Layer, string>>();
  // The caller of now, not of the time the reading started.
  const broken = useEffectEvent(() => onBroken?.());
  useEffect(() => {
    let live = true;
    read(url).then(
      (result) => live && setMasks(result),
      () => live && broken(),
    );
    return () => {
      live = false;
    };
  }, [url]);
  return (
    <span className="block w-full p-2">
      <svg
        aria-hidden="true"
        viewBox={`0 0 ${SIDE} ${SIDE}`}
        className="block aspect-square w-full"
      >
        {masks &&
          (Object.keys(LAYER_CLASSES) as Layer[]).map((layer) => (
            <Fragment key={layer}>
              <mask id={`${id}-${layer}`}>
                <image href={masks[layer]} width={SIDE} height={SIDE} />
              </mask>
              <rect
                data-layer={layer}
                width={SIDE}
                height={SIDE}
                mask={`url(#${id}-${layer})`}
                className={LAYER_CLASSES[layer]}
              />
            </Fragment>
          ))}
      </svg>
    </span>
  );
}
