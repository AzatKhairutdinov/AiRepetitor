// The first page draws nothing of its own, so it has no picture: the test follows where it leads.
import { getProfilesListProfilesQueryKey } from "@airepetitor/contract/react-query";
import { Route, Routes, useParams } from "react-router";
import { expect, it } from "vitest";
import { page } from "vitest/browser";
import { PROFILES } from "../../screenshot/fixtures.ts";
import { show } from "../../screenshot/harness.tsx";
import { ChooseProfile } from "./ChooseProfile.tsx";

function Opened() {
  return <p>Открыт язык {useParams().profileId}</p>;
}

it("opens the language last used on this device", async () => {
  localStorage.setItem("airepetitor.lastProfile", "p2");
  show(
    <Routes>
      <Route path="/" element={<ChooseProfile />} />
      <Route path="/profiles/:profileId" element={<Opened />} />
    </Routes>,
    { seed: (put) => put(getProfilesListProfilesQueryKey(), PROFILES) },
  );
  await expect.element(page.getByText("Открыт язык p2")).toBeVisible();
});
