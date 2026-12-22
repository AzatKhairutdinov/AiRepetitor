import {
  getMaterialsGetTextbookEntriesQueryKey,
  getProfilesGetTextbookQueryKey,
} from "@airepetitor/contract/react-query";
import { expect, it } from "vitest";
import { page } from "vitest/browser";
import { MATERIAL_ID, PROFILE, TEXTBOOK, TOUCHED } from "../../screenshot/fixtures.ts";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { TextbookPanel } from "./TextbookPanel.tsx";

const VERSION = "done";

it("shows the Textbook beside the card with the touched Entries open", async () => {
  show(
    <TextbookPanel
      profileId={PROFILE.id}
      materialId={MATERIAL_ID}
      serbian={false}
      version={VERSION}
    />,
    {
      // The version is the last part of both keys.
      seed: (put) => {
        put([...getProfilesGetTextbookQueryKey(PROFILE.id), VERSION], TEXTBOOK);
        put([...getMaterialsGetTextbookEntriesQueryKey(MATERIAL_ID), VERSION], TOUCHED);
      },
    },
  );
  await matchScreen("textbook-panel");
});

it("lies over the top menu on a phone, so «← К материалу» can be pressed", async () => {
  await page.viewport(360, 800);
  show(
    <TextbookPanel
      profileId={PROFILE.id}
      materialId={MATERIAL_ID}
      serbian={false}
      version={VERSION}
    />,
    {
      inShell: true,
      seed: (put) => {
        put([...getProfilesGetTextbookQueryKey(PROFILE.id), VERSION], TEXTBOOK);
        put([...getMaterialsGetTextbookEntriesQueryKey(MATERIAL_ID), VERSION], TOUCHED);
      },
    },
  );
  await page.getByRole("button", { name: "Учебник", exact: true }).click();
  const back = page.getByRole("button", { name: "← К материалу" });
  await expect.element(back).toBeVisible();
  const { x, y, width, height } = back.element().getBoundingClientRect();
  const onTop = document.elementFromPoint(x + width / 2, y + height / 2);
  expect(back.element().contains(onTop)).toBe(true);
});
