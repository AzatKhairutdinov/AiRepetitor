import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { App } from "./App.tsx";

const routes = [{ path: "/", element: <p>Выбор профиля</p> }];

const openRoutes = [{ path: "/join/:token", element: <p>Приглашение в класс</p> }];

const render = (session: { data: unknown; isPending: boolean }, at = "/") =>
  renderToStaticMarkup(
    <MemoryRouter initialEntries={[at]}>
      <App
        routes={routes}
        openRoutes={openRoutes}
        useSession={() => session}
        signIn={<p>Вход</p>}
      />
    </MemoryRouter>,
  );

describe("App", () => {
  it("shows «Загрузка…» while the session is read", () => {
    expect(render({ data: null, isPending: true })).toContain("Загрузка…");
  });

  it("shows the sign-in screen when there is no session", () => {
    const out = render({ data: null, isPending: false });
    expect(out).toContain("Вход");
    expect(out).not.toContain("Выбор профиля");
  });

  it.each(["/sign-in", "/sign-up", "/sign-up/tutor", "/profiles/abc"])(
    "shows the sign-in screen at %s when there is no session",
    (at) => {
      expect(render({ data: null, isPending: false }, at)).toContain("Вход");
    },
  );

  it("shows an open page with no session, and while the session is read", () => {
    for (const isPending of [true, false]) {
      const out = render({ data: null, isPending }, "/join/abc");
      expect(out).toContain("Приглашение в класс");
      expect(out).not.toContain("Вход");
    }
  });

  it("draws the route table when there is a session", () => {
    const out = render({ data: { user: {} }, isPending: false });
    expect(out).toContain("Выбор профиля");
    expect(out).not.toContain("Вход");
  });
});
