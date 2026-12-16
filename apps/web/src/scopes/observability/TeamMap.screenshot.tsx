import { expect, it } from "vitest";
import { page } from "vitest/browser";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { TeamMap } from "./TeamMap.tsx";

/** LikeC4 draws inside a shadow root: wait until the canvas holds its nodes and lines. */
const canvasDrawn = () =>
  expect
    .poll(() => {
      const root = document.querySelector("[data-likec4-instance]")?.shadowRoot;
      return (
        (root?.querySelectorAll(".react-flow__node").length ?? 0) > 0 &&
        (root?.querySelectorAll(".react-flow__edge").length ?? 0) > 0
      );
    })
    .toBe(true);

it("draws the business view of the system map", async () => {
  show(<TeamMap />, { inShell: true, seed: () => undefined });
  await canvasDrawn();
  await matchScreen("team-map-business");
});

it("draws the engineering view of the system map", async () => {
  show(<TeamMap />, { inShell: true, seed: () => undefined });
  await page.getByRole("button", { name: "Инженерия" }).click();
  await canvasDrawn();
  await matchScreen("team-map-engineering");
});
