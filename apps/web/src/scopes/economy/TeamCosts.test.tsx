import { getTeamListCostsQueryKey } from "@airepetitor/contract/react-query";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import type { MaterialCost } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { TeamCosts } from "./TeamCosts.tsx";

const call = (
  step: "collectWords" | "reviewWords" | "describePictures" | "drawPicture" | "checkPicture",
) => ({
  step,
  role: "tutor" as const,
  models: ["model-a"],
  calls: 1,
  inputTokens: 0,
  outputTokens: 0,
  reasoningTokens: 0,
  audioMinutes: 0,
  costMicroUsd: 1_000,
});

const material: MaterialCost = {
  materialId: "m1",
  title: "Урок 1",
  createdAt: "2026-03-14T09:36:10Z",
  costMicroUsd: 5_000,
  steps: [
    call("collectWords"),
    call("reviewWords"),
    call("describePictures"),
    call("drawPicture"),
    call("checkPicture"),
  ],
  calls: [],
  versions: [],
};

describe("TeamCosts", () => {
  it("names the costs of the word steps and of the pictures", () => {
    const client = new QueryClient();
    client.setQueryData(getTeamListCostsQueryKey(), { status: 200, data: { items: [material] } });
    const out = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <TeamCosts />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    for (const name of [
      "слова урока",
      "проверка слов урока",
      "описания картинок",
      "рисование картинок",
      "проверка картинок",
    ])
      expect(out).toContain(`>${name}<`);
  });
});
