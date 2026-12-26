import {
  getListLanguagesQueryKey,
  getTeamListVerbsQueryKey,
} from "@airepetitor/contract/react-query";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { TeamVerbs } from "./TeamVerbs.tsx";

function page(response: unknown) {
  const client = new QueryClient();
  client.setQueryData(getTeamListVerbsQueryKey(), response);
  client.setQueryData(getListLanguagesQueryKey(), {
    status: 200,
    data: { items: [{ code: "es", name: "Испанский" }] },
  });
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <TeamVerbs />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("TeamVerbs", () => {
  it("shows the language, the verb, what is missing and the time of the last try", () => {
    const triedAt = "2026-03-14T09:36:10Z";
    const out = page({
      status: 200,
      data: {
        items: [{ language: "es", verb: "abolir", missing: "нет форм: Presente (yo)", triedAt }],
      },
    });
    for (const cell of [
      "Испанский",
      "abolir",
      "нет форм: Presente (yo)",
      new Date(triedAt).toLocaleString("ru-RU"),
    ])
      expect(out).toContain(`>${cell}<`);
  });

  it("says so when every table is full", () => {
    expect(page({ status: 200, data: { items: [] } })).toContain("Все таблицы собраны.");
  });

  it("is closed for a person outside the Team", () => {
    const out = page({ status: 403, data: { message: "Только для команды" } });
    expect(out).toContain("Страница только для команды.");
  });
});
