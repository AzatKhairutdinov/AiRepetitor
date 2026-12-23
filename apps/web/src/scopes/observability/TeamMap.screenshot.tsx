import { expect, it } from "vitest";
import { page } from "vitest/browser";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { TeamMap } from "./TeamMap.tsx";

/** The map counts as still when the polls see the same picture this many times in a row. */
const STILL_POLLS = 3;

interface Canvas {
  /** The node ids: they name the view that is drawn. */
  view: string;
  /** The nodes' boxes, the lines' paths and the fit of the view, in one string. */
  picture: string;
  /** Every node is measured and shown, and every line has its path. */
  complete: boolean;
}

/** Reads the canvas LikeC4 draws inside its shadow root; nothing while it has no node or no line. */
function readCanvas(): Canvas | undefined {
  const root = document.querySelector("[data-likec4-instance]")?.shadowRoot;
  const nodes = [...(root?.querySelectorAll<HTMLElement>(".react-flow__node") ?? [])];
  const edges = [...(root?.querySelectorAll(".react-flow__edge") ?? [])];
  if (!root || nodes.length === 0 || edges.length === 0) return undefined;

  const boxes = nodes.map((node) => {
    const { x, y, width, height } = node.getBoundingClientRect();
    return [node.dataset.id, Math.round(x), Math.round(y), Math.round(width), Math.round(height)];
  });
  const paths = edges.map((edge) =>
    [...edge.querySelectorAll("path")].map((path) => path.getAttribute("d") ?? ""),
  );
  // React Flow hides a node until it has measured it, then moves the fit of the view.
  const fit = root.querySelector<HTMLElement>(".react-flow__viewport")?.style.transform ?? "";
  return {
    view: nodes.map((node) => node.dataset.id).join(","),
    picture: JSON.stringify({ fit, boxes, paths }),
    complete:
      nodes.every((node) => node.style.visibility !== "hidden" && node.offsetWidth > 0) &&
      paths.every((d) => d.some(Boolean)),
  };
}

/**
 * Waits until the map is fully drawn and still: every node measured and shown, every line with its
 * path, and the same picture on `STILL_POLLS` polls in a row, so the fit and the moves are over.
 * `leaving` is the view the map moves away from: while it is drawn, the new view is not. Returns the view drawn.
 */
async function canvasDrawn(leaving?: string) {
  let last: string | undefined;
  let still = 0;
  let view = "";
  await expect
    .poll(
      () => {
        const canvas = readCanvas();
        if (!canvas?.complete || canvas.view === leaving) {
          last = undefined;
          return false;
        }
        still = canvas.picture === last ? still + 1 : 1;
        last = canvas.picture;
        view = canvas.view;
        return still >= STILL_POLLS;
      },
      { timeout: 10_000 },
    )
    .toBe(true);
  return view;
}

it("draws the business view of the system map", async () => {
  show(<TeamMap />, { inShell: true, seed: () => undefined });
  await canvasDrawn();
  await matchScreen("team-map-business");
});

it("draws the engineering view of the system map", async () => {
  show(<TeamMap />, { inShell: true, seed: () => undefined });
  const business = await canvasDrawn();
  await page.getByRole("button", { name: "Инженерия" }).click();
  await canvasDrawn(business);
  await matchScreen("team-map-engineering");
});
