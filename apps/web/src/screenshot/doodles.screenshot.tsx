// A doodle takes only a free place, which needs the layout of a real browser, so this test runs with
// the screenshot tests.
import { useState } from "react";
import { expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { show } from "./harness.tsx";
import { Doodles, Hatching } from "@/components/kit/doodles.tsx";
import { EntryField, EntrySheet } from "@/components/kit/entry-sheet.tsx";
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

/** A sheet of the entry with its doodles; its button puts so much on it that no place stays free. */
function Entry() {
  const [full, setFull] = useState(false);
  return (
    <EntrySheet
      title="Вход"
      action="Войти"
      onSubmit={(e) => e.preventDefault()}
      doodles={<Doodles screen="signIn" place="entry" />}
    >
      <EntryField id="email" label="Почта" />
      <Button type="button" onClick={() => setFull(true)}>
        Заполнить
      </Button>
      {full && Array.from({ length: 8 }, (_, i) => <EntryField key={i} id={`f${i}`} label="Имя" />)}
    </EntrySheet>
  );
}

/** A sheet that waits; the line above the squares is not a whole number of rows. */
function Waiting() {
  return (
    <EntrySheet squared title="Готовим урок">
      <div className="h-1" />
      <Hatching />
    </EntrySheet>
  );
}

const hatched = () => [...document.querySelectorAll('[data-slot="hatching"] .animate-hatch')];

const entryPage = () => document.querySelector('[data-slot="entry-page"]')!.getBoundingClientRect();

const drawn = (place: "margin" | "strip" | "corner") => [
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

it("draws in the left strip of a sheet of the entry on a computer", async () => {
  show(<Entry />, { seed: () => undefined });
  await expect.poll(() => drawn("strip").length).toBeGreaterThan(2);
  for (const doodle of drawn("strip"))
    expect(doodle.getBoundingClientRect().right).toBeLessThanOrEqual(entryPage().left + 49);
  expect(drawn("corner")).toHaveLength(0);
});

it("draws at the bottom of a sheet of the entry on a phone, and only while it is free", async () => {
  await page.viewport(360, 800);
  show(<Entry />, { seed: () => undefined });
  await expect.poll(() => drawn("corner")).toHaveLength(1);
  expect(drawn("strip")).toHaveLength(0);
  const doodle = drawn("corner")[0]!.getBoundingClientRect();
  for (const content of document.querySelectorAll("h1, label, input, button"))
    expect(meet(doodle, content.getBoundingClientRect())).toBe(false);

  await page.getByRole("button", { name: "Заполнить" }).click();
  await expect.poll(() => drawn("corner")).toHaveLength(0);
});

it.each([
  { device: "a computer", width: 1280, left: 96, columns: 17 },
  { device: "a phone", width: 360, left: 48, columns: 12 },
])(
  "hatches whole squares of the sheet on $device, all at once with «less motion»",
  async ({ width, left, columns }) => {
    await page.viewport(width, 800);
    show(<Waiting />, { seed: () => undefined });
    // 14 rows, each at most two squares short.
    await expect.poll(() => hatched().length).toBeGreaterThanOrEqual(14 * (columns - 2));
    const sheet = entryPage();
    const rows = new Set<number>();
    for (const square of hatched()) {
      const box = square.getBoundingClientRect();
      const column = Math.floor((box.left - sheet.left) / 24);
      const row = Math.floor((box.top - sheet.top) / 24);
      expect(Math.floor((box.right - sheet.left) / 24)).toBe(column);
      expect(Math.floor((box.bottom - sheet.top) / 24)).toBe(row);
      expect(column).toBeGreaterThanOrEqual(left / 24);
      expect(column).toBeLessThan(left / 24 + columns);
      rows.add(row);
    }
    expect(rows.size).toBe(14);
  },
);

it("hatches one square after another, row by row", async () => {
  const real = window.matchMedia.bind(window);
  const motion = vi
    .spyOn(window, "matchMedia")
    .mockImplementation((query) => real(query.includes("reduced-motion") ? "not all" : query));
  show(<Waiting />, { seed: () => undefined });
  await expect.poll(() => hatched().length).toBeGreaterThan(0);
  const first = hatched().length;
  expect(first).toBeLessThan(17);
  await expect.poll(() => hatched().length).toBeGreaterThan(first);
  motion.mockRestore();
});
