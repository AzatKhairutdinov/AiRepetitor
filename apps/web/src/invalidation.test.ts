import {
  getMaterialsConfirmUploadMutationOptions,
  getMaterialsDeleteMaterialMutationOptions,
  getMaterialsGetDigestQueryKey,
  getMaterialsGetMaterialQueryKey,
  getMaterialsListMessagesQueryKey,
  getMaterialsRetryMaterialMutationOptions,
  getProfileMaterialsCreateMaterialMutationOptions,
  getProfileMaterialsListMaterialsQueryKey,
  getProfilesCreateProfileMutationOptions,
  getProfilesListProfilesQueryKey,
  getRetrySourceMutationOptions,
  getTeamRedoMaterialMutationOptions,
} from "@airepetitor/contract/react-query";
import { MutationObserver, type MutationObserverOptions, QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const MATERIAL = "m1";
const PROFILE = "p1";
const keys = {
  material: getMaterialsGetMaterialQueryKey(MATERIAL),
  messages: getMaterialsListMessagesQueryKey(MATERIAL),
  digest: getMaterialsGetDigestQueryKey(MATERIAL),
  materials: getProfileMaterialsListMaterialsQueryKey(PROFILE),
  profiles: getProfilesListProfilesQueryKey(),
};

beforeEach(() => {
  vi.stubGlobal("fetch", async () => new Response("{}", { status: 200 }));
});
afterEach(() => {
  vi.unstubAllGlobals();
});

/** Runs a mutation over a client that holds every query the screens read; names the stale ones. */
async function staleAfter<TData, TVariables>(
  options: (client: QueryClient) => MutationObserverOptions<TData, unknown, TVariables, unknown>,
  variables: TVariables,
) {
  const client = new QueryClient();
  for (const key of Object.values(keys)) client.setQueryData(key, {});
  await new MutationObserver(client, options(client)).mutate(variables);
  return Object.entries(keys)
    .filter(([, key]) => client.getQueryState(key)?.isInvalidated)
    .map(([name]) => name);
}

describe("a change refreshes what the screens read", () => {
  it("confirming an upload refreshes the card, the Chat and the menu list", async () => {
    const stale = await staleAfter(getMaterialsConfirmUploadMutationOptions, {
      materialId: MATERIAL,
    });
    expect(stale).toEqual(expect.arrayContaining(["material", "messages", "digest", "materials"]));
    expect(stale).not.toContain("profiles");
  });

  it("retrying a Material refreshes the card, the Chat and the menu list", async () => {
    const stale = await staleAfter(getMaterialsRetryMaterialMutationOptions, {
      materialId: MATERIAL,
    });
    expect(stale).toEqual(expect.arrayContaining(["material", "messages", "materials"]));
  });

  it("retrying a Source refreshes the card, the Chat and the menu list", async () => {
    const stale = await staleAfter(getRetrySourceMutationOptions, { sourceId: "s1" });
    expect(stale).toEqual(expect.arrayContaining(["material", "messages", "materials"]));
  });

  it("«Сделать заново» refreshes the card, the Chat and the menu list", async () => {
    const stale = await staleAfter(getTeamRedoMaterialMutationOptions, { materialId: MATERIAL });
    expect(stale).toEqual(expect.arrayContaining(["material", "messages", "materials"]));
  });

  it("deleting a Material refreshes the menu list", async () => {
    const stale = await staleAfter(getMaterialsDeleteMaterialMutationOptions, {
      materialId: MATERIAL,
    });
    expect(stale).toContain("materials");
  });

  it("creating a Material refreshes the menu list", async () => {
    const stale = await staleAfter(getProfileMaterialsCreateMaterialMutationOptions, {
      profileId: PROFILE,
      data: { sources: [] },
    });
    expect(stale).toContain("materials");
  });

  it("creating a Profile refreshes the list of Profiles", async () => {
    const stale = await staleAfter(getProfilesCreateProfileMutationOptions, {
      data: { language: "sr" },
    });
    expect(stale).toEqual(["profiles"]);
  });
});
