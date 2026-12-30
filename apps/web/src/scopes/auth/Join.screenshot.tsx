// The page of the Tutor's link: its states on a computer and on a phone, and each way in.
import { getInvitationsGetInvitationQueryKey } from "@airepetitor/contract/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import type { Invitation } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { authClient } from "./auth.ts";
import { Join } from "./Join.tsx";

// The auth client keeps the `fetch` it started with, so the test stands in for the client itself.
vi.mock("./auth.ts", () => {
  const taken = () => vi.fn(() => Promise.resolve({ error: null }));
  return {
    authClient: {
      useSession: vi.fn(),
      signIn: { email: taken(), username: taken() },
      signUp: { email: taken() },
      signOut: taken(),
    },
  };
});

const CLASS_NAME = "Английский A2";
const TUTOR_NAME = "Анна Смирнова";
const CLASS = { className: CLASS_NAME, tutorName: TUTOR_NAME };
const typed = "Zx9-kq41";
const open = vi.fn();

const session = (user: object | null) =>
  vi.mocked(authClient.useSession).mockReturnValue({
    data: user && { user },
    isPending: false,
  } as ReturnType<typeof authClient.useSession>);

beforeEach(() => {
  vi.clearAllMocks();
  session(null);
});

const link = (invitation: Invitation) =>
  show(<Join open={open} />, {
    at: "/join/t1",
    route: "/join/:token",
    seed: (put) => put(getInvitationsGetInvitationQueryKey("t1"), invitation),
  });

/** Answers the next call of the API. */
function serve(status: number, body: object) {
  const call = vi.fn((_url: string, _init?: RequestInit) =>
    Promise.resolve(new Response(JSON.stringify(body), { status })),
  );
  vi.stubGlobal("fetch", call);
  return call;
}

const button = (name: string) => page.getByRole("button", { name, exact: true });
const field = (label: string) => page.getByLabelText(label, { exact: true });
const heading = (name: string) => page.getByRole("heading", { name });

describe.each([
  { size: "desktop", width: 1280 },
  { size: "phone", width: 360 },
])("the link on a $size", ({ size, width }) => {
  beforeEach(async () => {
    await page.viewport(width, 800);
  });

  it.each([
    ["join", { state: "join", ...CLASS }, "Приглашение в класс"],
    ["join-reset", { state: "reset", ...CLASS }, "Новый пароль"],
    ["join-dead", { state: "dead" }, "Ссылка больше не работает"],
  ] as const)("shows the page «%s»", async (name, invitation, title) => {
    link(invitation);
    await expect.element(heading(title)).toBeVisible();
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
    await matchScreen(`${name}-${size}`, undefined, width);
  });
});

it("shows what the Tutor sees before the person enters", async () => {
  link({ state: "join", ...CLASS });
  await expect.element(page.getByText(/Преподаватель увидит, какие домашки/)).toBeVisible();
  await expect.element(page.getByText(/Всё письмо преподаватель не увидит\./)).toBeVisible();
});

it("makes an account from a login and a password, and opens the class notebook", async () => {
  link({ state: "join", ...CLASS });
  const call = serve(201, { profileId: "p7" });
  await field("Придумайте логин").fill("anna");
  await field("Придумайте пароль").fill(typed);
  await button("Войти в класс").click();
  await vi.waitFor(() => expect(open).toHaveBeenCalledWith("/profiles/p7"));
  expect(call.mock.calls[0]![0]).toBe("/invitations/t1/account");
  expect(JSON.parse(call.mock.calls[0]![1]!.body as string)).toEqual({
    login: "anna",
    password: typed,
  });
});

it("sends nothing while the login breaks the rules, and says a taken login", async () => {
  link({ state: "join", ...CLASS });
  const call = serve(409, { message: "Этот логин занят. Придумайте другой." });
  await field("Придумайте логин").fill("a b");
  await field("Придумайте пароль").fill(typed);
  await button("Войти в класс").click();
  await expect.element(page.getByRole("alert")).toMatchTextContent(/Логин – от 3 до 30/);
  await expect.element(field("Придумайте логин")).toHaveFocus();
  expect(call).not.toHaveBeenCalled();

  await field("Придумайте логин").fill("anna");
  await button("Войти в класс").click();
  await expect.element(page.getByRole("alert")).toMatchTextContent(/Этот логин занят\./);
  expect(open).not.toHaveBeenCalled();
});

it("signs a person with an account in, then adds the class", async () => {
  link({ state: "join", ...CLASS });
  const call = serve(200, { profileId: "p7" });
  await button("У меня уже есть аккаунт").click();
  await field("Почта или логин").fill("anna");
  await field("Пароль").fill(typed);
  await button("Войти").click();
  await vi.waitFor(() => expect(open).toHaveBeenCalledWith("/profiles/p7"));
  expect(authClient.signIn.username).toHaveBeenCalledWith({ username: "anna", password: typed });
  expect(call.mock.calls[0]![0]).toBe("/invitations/t1/join");
});

it("adds the class to the signed-in account, and never shows its internal address", async () => {
  session({ email: "0b1c@login.invalid", username: "anna" });
  link({ state: "join", ...CLASS });
  await expect.element(page.getByText(/Вы вошли как anna\./)).toBeVisible();
  expect(document.body.textContent).not.toContain("login.invalid");
  await expect.element(button("Выйти")).toBeVisible();
  serve(200, { profileId: "p7" });
  await button("Войти в класс").click();
  await vi.waitFor(() => expect(open).toHaveBeenCalledWith("/profiles/p7"));
});

it("signs nobody in for an account that keeps its password, and offers no new one", async () => {
  link({ state: "signIn", ...CLASS });
  await expect
    .element(page.getByText("Войдите в свой аккаунт, чтобы открыть класс."))
    .toBeVisible();
  await expect.element(field("Почта или логин")).toBeVisible();
  const forgot = "Забыли пароль? Напишите преподавателю: новый пароль даст владелец приложения.";
  await expect.element(page.getByText(forgot)).toBeVisible();
  expect(button("Создать новый аккаунт").query()).toBeNull();
});

it("sets a new password by the link", async () => {
  link({ state: "reset", ...CLASS });
  const call = serve(200, {});
  await field("Придумайте новый пароль").fill(typed);
  await button("Сохранить пароль").click();
  await vi.waitFor(() => expect(open).toHaveBeenCalledWith("/"));
  expect(call.mock.calls[0]![0]).toBe("/invitations/t1/password");
});
