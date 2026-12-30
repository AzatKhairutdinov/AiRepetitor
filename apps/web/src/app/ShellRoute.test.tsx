import {
  getGetOnboardingQueryKey,
  getProfilesListProfilesQueryKey,
  getTeamListFlowsQueryKey,
} from "@airepetitor/contract/react-query";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router";
import { describe, expect, it } from "vitest";
import { ShellRoute } from "./ShellRoute.tsx";

const PROFILE = { id: "p1", language: "en", name: "Английский", createdAt: "2026-03-01T08:00:00Z" };

const draw = (at: string, profiles: (typeof PROFILE)[], step = "finished") => {
  const client = new QueryClient();
  client.setQueryData(getGetOnboardingQueryKey(), { status: 200, data: { step } });
  client.setQueryData(getProfilesListProfilesQueryKey(), {
    status: 200,
    data: { items: profiles },
  });
  client.setQueryData(getTeamListFlowsQueryKey(), { status: 403, data: {} });
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[at]}>
        <Routes>
          <Route element={<ShellRoute useAccount={() => ({ email: "anna@example.com" })} />}>
            <Route path="*" element={<b>экран</b>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

describe("ShellRoute", () => {
  it("shows no menu at the first choice of a language", () => {
    expect(draw("/languages", [])).toBe("<b>экран</b>");
  });

  it("shows no menu while the entry steps show, also to an account with a language", () => {
    for (const step of ["lang", "first", "wait"]) {
      expect(draw("/languages", [PROFILE], step)).toBe("<b>экран</b>");
    }
  });

  it("shows the menu of the last used language where the address names none", () => {
    for (const at of ["/languages", "/team/flows"]) {
      const out = draw(at, [PROFILE]);
      expect(out).toMatch(/<a[^>]*href="\/profiles\/p1\/textbook"[^>]*>Учебник<\/a>/);
      expect(out).toContain("<b>экран</b>");
    }
  });
});
