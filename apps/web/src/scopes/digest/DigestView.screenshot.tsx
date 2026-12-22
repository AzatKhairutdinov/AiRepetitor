import { expect, it } from "vitest";
import { page } from "vitest/browser";
import type { Digest } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { DIGEST } from "../../screenshot/fixtures.ts";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { DigestView } from "./DigestView.tsx";

const lesson = (digest: Digest = DIGEST, serbian = false) =>
  show(<DigestView digest={digest} title="Past Simple" language="Английский" serbian={serbian} />, {
    seed: () => undefined,
  });

/** The texts behind the yellow marker, in page order. */
const marked = () => [...document.querySelectorAll("mark.bg-marker")].map((m) => m.textContent);

it("shows the Digest as a squared page: the blocks, the mistakes and the words", async () => {
  lesson();
  await matchScreen("digest-view");
});

it("draws only a line under a word with a hint, with no box around it", async () => {
  lesson();
  await expect.element(page.getByRole("article", { name: "Конспект" })).toBeVisible();
  const word = document.querySelector('[role="tooltip"]')!.parentElement!;
  const { borderTopWidth, borderRightWidth, borderLeftWidth, borderBottomStyle } =
    getComputedStyle(word);
  expect([borderTopWidth, borderRightWidth, borderLeftWidth]).toEqual(["0px", "0px", "0px"]);
  expect(borderBottomStyle).toBe("dotted");
});

it("puts the marker behind each main phrase", async () => {
  lesson();
  await expect.element(page.getByRole("article", { name: "Конспект" })).toBeVisible();
  expect(marked()).toEqual(["прошедшее время", "окончание -ed"]);
});

it("marks the whole «О чём материал» of a lesson with no main phrase", async () => {
  const { keyPhrases: _, ...old } = DIGEST;
  lesson(old);
  await expect.element(page.getByRole("article", { name: "Конспект" })).toBeVisible();
  expect(marked()).toEqual([DIGEST.about]);
});

it("keeps the marker on the same phrases while a Serbian lesson shows in Cyrillic", async () => {
  lesson(
    {
      ...DIGEST,
      about: "Урок про glagol biti в настоящем времени.",
      blocks: [
        {
          id: "b1",
          title: "Правильные глаголы",
          rules: ["У biti есть краткие формы."],
          examples: [{ target: "Ja sam ovde.", translation: "Я здесь." }],
        },
      ],
      keyPhrases: ["glagol biti", "краткие формы"],
    },
    true,
  );
  await page.getByRole("button", { name: "Ћирилица" }).click();
  await expect.element(page.getByText("Ја сам овде.")).toBeVisible();
  expect(marked()).toEqual(["glagol biti", "краткие формы"]);
});
