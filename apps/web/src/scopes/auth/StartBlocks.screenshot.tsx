// The stacked comparison table of the start page. It takes no picture, so it needs no reference
// image: it is here for the browser, which applies the classes of a narrow window.
import { expect, it } from "vitest";
import { page } from "vitest/browser";
import { show } from "../../screenshot/harness.tsx";
import { CompareBlock } from "./StartBlocks.tsx";
import { START_TEXTS } from "./startTexts.ts";

it("keeps each name of the comparison over its own column on a phone, also for a screen reader", async () => {
  await page.viewport(360, 800);
  show(<CompareBlock />, { seed: () => undefined });
  // A role finds only what a screen reader gets, so a cell that `display` hides is not among them.
  const [head, moment] = [page.getByRole("row").nth(0), page.getByRole("row").nth(1)];
  const columns = head.getByRole("columnheader").elements();
  const answers = moment.getByRole("cell").elements();
  expect(head.getByRole("cell").elements()).toHaveLength(1);
  expect(columns.map((column) => column.textContent)).toEqual(START_TEXTS.compare.columns);
  // And the eye sees each name over its answers.
  const left = (part: Element) => part.getBoundingClientRect().left;
  expect(columns.map(left)).toEqual(answers.map(left));
});
