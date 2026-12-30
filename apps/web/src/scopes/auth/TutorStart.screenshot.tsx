// Where «Создать аккаунт» as «Репетитор» leads a person who is not let in.
import { getProfilesListProfilesQueryKey } from "@airepetitor/contract/react-query";
import { describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import type { ProfileList } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { TutorStart } from "./TutorStart.tsx";

const PROFILES: ProfileList = { items: [], classes: [], tutor: false, removalMessageDue: false };

const start = (tutor: boolean) =>
  show(<TutorStart />, {
    at: "/tutor-start",
    seed: (put) => put(getProfilesListProfilesQueryKey(), { ...PROFILES, tutor }),
  });

describe.each([
  { size: "desktop", width: 1280 },
  { size: "phone", width: 360 },
])("the start of a Tutor on a $size", ({ size, width }) => {
  it("says to a person who is not let in why, with the way on", async () => {
    await page.viewport(width, 800);
    start(false);
    await expect
      .element(page.getByText(/Кабинет репетитора пока в пробном режиме\./))
      .toBeVisible();
    await expect
      .element(page.getByRole("link", { name: "Продолжить как ученик" }))
      .toHaveAttribute("href", "/");
    await matchScreen(`tutor-trial-${size}`, undefined, width);
  });
});
