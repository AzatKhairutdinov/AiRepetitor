// A doodle takes only a free place, which needs the layout of a real browser, so this test runs with
// the screenshot tests.
import { useState } from "react";
import { expect, it } from "vitest";
import { page } from "vitest/browser";
import { show } from "./harness.tsx";
import { Doodles } from "@/components/kit/doodles.tsx";
import { Spread, SpreadFull } from "@/components/kit/spread.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Text } from "@/components/ui/text.tsx";

/** A tall sheet with doodles; its buttons put a text into the empty corner and open it again. */
function Sheet({ screen }: { screen: "break" | "result" | "homework" }) {
  const [full, setFull] = useState(false);
  const [opened, setOpened] = useState(0);
  return (
    <Spread>
      <SpreadFull>
        <Button type="button" onClick={() => setFull(true)}>
          Заполнить
        </Button>
        <Button type="button" onClick={() => setOpened(opened + 1)}>
          Открыть снова
        </Button>
        <div className="h-screen" />
      </SpreadFull>
      {full && (
        <div className="absolute right-16 bottom-6">
          <Text>Подпись в углу листа</Text>
        </div>
      )}
      <Doodles key={opened} screen={screen} place="both" />
    </Spread>
  );
}

const drawn = (place: "margin" | "corner") => [
  ...document.querySelectorAll(`[data-slot="doodles"] [data-place="${place}"]`),
];

const meet = (a: DOMRect, b: DOMRect) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

it("draws in an empty corner, and takes the drawing away when content comes there", async () => {
  show(<Sheet screen="break" />, { seed: () => undefined });
  await expect.poll(() => drawn("corner")).toHaveLength(1);
  const doodle = drawn("corner")[0]!.getBoundingClientRect();
  for (const content of document.querySelectorAll("button"))
    expect(meet(doodle, content.getBoundingClientRect())).toBe(false);

  await page.getByRole("button", { name: "Заполнить" }).click();
  await expect.poll(() => drawn("corner")).toHaveLength(0);
  expect(drawn("margin").length).toBeGreaterThan(0);
});

it("draws one column of hatched squares in the margin of a narrow window", async () => {
  await page.viewport(360, 800);
  show(<Sheet screen="homework" />, { seed: () => undefined });
  await expect.poll(() => drawn("margin")).toHaveLength(1);
  const sheet = document.querySelector('[data-slot="spread"]')!.getBoundingClientRect();
  const doodle = drawn("margin")[0]!.getBoundingClientRect();
  expect(doodle.left).toBeGreaterThanOrEqual(sheet.left);
  expect(doodle.right).toBeLessThanOrEqual(sheet.left + 24);
  expect(drawn("corner")).toHaveLength(0);
});

it("lets the doodles of a screen come in only the first time it opens", async () => {
  show(<Sheet screen="result" />, { seed: () => undefined });
  const appearing = () => document.querySelectorAll('[data-slot="doodles"] .animate-doodle');
  await expect.poll(() => drawn("corner")).toHaveLength(1);
  expect(appearing().length).toBeGreaterThan(0);

  await page.getByRole("button", { name: "Открыть снова" }).click();
  await expect.poll(() => drawn("corner")).toHaveLength(1);
  expect(appearing()).toHaveLength(0);
});
