import {
  getMaterialsGetDigestQueryKey,
  getMaterialsGetMaterialQueryKey,
  getMaterialsGetTextbookEntriesQueryKey,
  getMaterialsListMessagesQueryKey,
  getProfilesGetTextbookQueryKey,
} from "@airepetitor/contract/react-query";
import { expect, it, vi } from "vitest";
import {
  DIGEST,
  MATERIAL,
  MATERIAL_ID,
  MESSAGES,
  PROFILE,
  TEXTBOOK,
  TOUCHED,
} from "../../screenshot/fixtures.ts";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { MaterialCard } from "./MaterialCard.tsx";

it("shows a Material with its Digest, Chat, Textbook and Sources", async () => {
  show(<MaterialCard />, {
    at: `/profiles/${PROFILE.id}/materials/${MATERIAL_ID}`,
    route: "/profiles/:profileId/materials/:materialId",
    inProfile: { profile: PROFILE, materials: [] },
    // The Chat's key ends with the Material's status, the Textbook's keys with its Textbook status.
    seed: (put) => {
      put(getMaterialsGetMaterialQueryKey(MATERIAL_ID), MATERIAL);
      put([...getMaterialsListMessagesQueryKey(MATERIAL_ID), MATERIAL.status], MESSAGES);
      put(getMaterialsGetDigestQueryKey(MATERIAL_ID), DIGEST);
      put([...getProfilesGetTextbookQueryKey(PROFILE.id), MATERIAL.textbookStatus], TEXTBOOK);
      put(
        [...getMaterialsGetTextbookEntriesQueryKey(MATERIAL_ID), MATERIAL.textbookStatus],
        TOUCHED,
      );
    },
  });
  await matchScreen("material-card");
});

it("reads the list of lessons while Processing still runs, so «Конспекты» shows the lesson", async () => {
  const reload = vi.fn();
  show(<MaterialCard />, {
    at: `/profiles/${PROFILE.id}/materials/${MATERIAL_ID}`,
    route: "/profiles/:profileId/materials/:materialId",
    inProfile: { profile: PROFILE, materials: [], reload },
    seed: (put) => {
      put(getMaterialsGetMaterialQueryKey(MATERIAL_ID), { ...MATERIAL, status: "processing" });
      put([...getMaterialsListMessagesQueryKey(MATERIAL_ID), "processing"], MESSAGES);
    },
  });
  await expect.poll(() => reload.mock.calls.length).toBe(1);
});
