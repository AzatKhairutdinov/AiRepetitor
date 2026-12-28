import { expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import type { Textbook } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { PROFILE, TEXTBOOK } from "../../screenshot/fixtures.ts";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { TextbookView } from "./TextbookView.tsx";

it("shows the topic list and the notebook of a Textbook", async () => {
  // Nothing is pressed, so no check is asked for.
  const checks = { check: vi.fn(), takeBack: vi.fn() };
  show(
    <TextbookView textbook={TEXTBOOK} serbian={false} profileId={PROFILE.id} checks={checks} />,
    { seed: () => undefined },
  );
  await matchScreen("textbook-view");
});

/** A rule whose heading and whose two blue forms take two lines each on a phone. */
const LONG: Textbook = {
  sections: [
    {
      key: "grammar",
      title: "Грамматика",
      topics: [
        {
          id: "t1",
          title: "Заимствования",
          entries: [
            {
              id: "e1",
              title: "Как передают слова из других языков",
              rule: [],
              view: {
                kind: "fork",
                fork: {
                  question: "Что передаю?",
                  branches: [
                    { label: "имя", form: "transkripcija stranih imena", example: "Šekspir" },
                    { label: "термин", form: "prevođenje stranih izraza", example: "Neboder" },
                  ],
                },
              },
              examples: [],
              seeAlso: [],
              angles: [],
            },
          ],
        },
      ],
    },
  ],
};

/** How far apart the lines of a heading are, and how high it is. */
const size = (element: Element) => [
  getComputedStyle(element).lineHeight,
  element.getBoundingClientRect().height,
];

it("keeps the two lines of a long rule heading and of a long blue form together", async () => {
  await page.viewport(360, 800);
  const checks = { check: vi.fn(), takeBack: vi.fn() };
  show(<TextbookView textbook={LONG} serbian={false} profileId={PROFILE.id} checks={checks} />, {
    seed: () => undefined,
  });
  const heading = page.getByRole("heading", { name: "Как передают слова из других языков" });
  await expect.element(heading).toBeVisible();
  expect(size(heading.element())).toEqual(["24px", 72]);
  const forms = document.querySelectorAll('[data-slot="contrast-form"] > p:first-child');
  expect(forms).toHaveLength(2);
  for (const form of forms) expect(size(form)).toEqual(["32px", 72]);
});
