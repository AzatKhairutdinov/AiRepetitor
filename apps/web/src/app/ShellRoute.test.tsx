import {
  getGetOnboardingQueryKey,
  getProfilesListProfilesQueryKey,
  getTeamListFlowsQueryKey,
  getTutorClassesListClassesQueryKey,
} from "@airepetitor/contract/react-query";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router";
import { describe, expect, it } from "vitest";
import { ShellRoute } from "./ShellRoute.tsx";

const PROFILE = { id: "p1", language: "en", name: "Английский", createdAt: "2026-03-01T08:00:00Z" };

const CLASSROOM = {
  id: "c1",
  name: "Испанский A2",
  language: "es",
  profileId: "p9",
  createdAt: "2026-03-01T08:00:00Z",
  learners: [],
};

const draw = (
  at: string,
  profiles: (typeof PROFILE)[],
  step = "finished",
  list: { classes?: object[]; tutor?: boolean } = {},
) => {
  const client = new QueryClient();
  client.setQueryData(getGetOnboardingQueryKey(), { status: 200, data: { step } });
  client.setQueryData(getProfilesListProfilesQueryKey(), {
    status: 200,
    data: { items: profiles, classes: [], tutor: false, ...list },
  });
  client.setQueryData(getTutorClassesListClassesQueryKey(), {
    status: 200,
    data: { items: [CLASSROOM] },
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

  it("calls an account with no «Имя» and no «Фамилия» by its e-mail", () => {
    expect(draw("/account", [PROFILE])).toContain(">anna@example.com<");
  });

  it("shows the tabs of the class to a Tutor in the cabinet", () => {
    const out = draw("/tutor/classes/c1", [], "finished", { tutor: true });
    expect(out).toMatch(/<a[^>]*href="\/tutor\/classes\/c1\/journal"[^>]*>Журнал<\/a>/);
    expect(out).not.toContain("Учебник");
  });

  it("opens the cabinet menu on «Мои данные» for a Tutor with no own notebook", () => {
    expect(draw("/account", [], "finished", { tutor: true })).toContain(">Уроки</a>");
    expect(draw("/account", [PROFILE], "finished", { tutor: true })).toContain(">Учебник</a>");
  });

  it("shows the menu to a class learner at the choice of a language", () => {
    const classes = [{ ...PROFILE, id: "p2", className: "Испанский A2", tutorName: "Анна" }];
    const out = draw("/languages", [], "finished", { classes });
    expect(out).toMatch(/<a[^>]*href="\/profiles\/p2\/textbook"[^>]*>Учебник<\/a>/);
  });
});
