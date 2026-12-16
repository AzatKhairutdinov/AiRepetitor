import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { App } from "./App.tsx";

const routes = [{ path: "/", element: <p>Выбор профиля</p> }];

const render = (session: { data: unknown; isPending: boolean }) =>
  renderToStaticMarkup(
    <MemoryRouter initialEntries={["/"]}>
      <App routes={routes} useSession={() => session} signIn={<p>Вход</p>} />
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

  it("draws the route table when there is a session", () => {
    const out = render({ data: { user: {} }, isPending: false });
    expect(out).toContain("Выбор профиля");
    expect(out).not.toContain("Вход");
  });
});
