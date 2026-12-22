import {
  getProfilesGetTextbookQueryKey,
  getProfilesListProfilesQueryKey,
  getTeamListFlowsQueryKey,
} from "@airepetitor/contract/react-query";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router";
import { describe, expect, it } from "vitest";
import { ShellRoute } from "./ShellRoute.tsx";

const PROFILE = { id: "p1", language: "en", name: "Английский", createdAt: "2026-03-01T08:00:00Z" };

const draw = (at: string, profiles: (typeof PROFILE)[]) => {
  const client = new QueryClient();
  client.setQueryData(getProfilesListProfilesQueryKey(), {
    status: 200,
    data: { items: profiles },
  });
  client.setQueryData(getTeamListFlowsQueryKey(), { status: 403, data: {} });
  const out = renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[at]}>
        <Routes>
          <Route
            element={
              <ShellRoute
                useAccount={() => ({ email: "anna@example.com" })}
                uploadDialog={() => null}
              />
            }
          >
            <Route path="*" element={<b>экран</b>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { out, client };
};

describe("ShellRoute", () => {
  it("shows no menu at the first choice of a language", () => {
    expect(draw("/languages", []).out).toBe("<b>экран</b>");
  });

  it("shows the menu of the last used language where the address names none", () => {
    for (const at of ["/languages", "/team/flows"]) {
      const { out, client } = draw(at, [PROFILE]);
      expect(out).toMatch(/<button[^>]*>Учебник/);
      expect(out).toContain("<b>экран</b>");
      // The list of «Учебник» reads the textbook of the same language.
      const queryKey = getProfilesGetTextbookQueryKey("p1");
      expect(client.getQueryCache().find({ queryKey })).toBeDefined();
    }
  });
});
