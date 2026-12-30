import { type ReactElement, useState } from "react";
import { useLocation } from "react-router";
import { beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { EntryField, EntrySheet } from "@/components/kit/entry-sheet.tsx";
import { NotebookCover } from "@/components/kit/notebook-cover.tsx";
import { Button } from "@/components/ui/button.tsx";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { authClient } from "./auth.ts";
import { SignIn } from "./SignIn.tsx";

// The auth client keeps the `fetch` it started with, so the test stands in for the client itself.
vi.mock("./auth.ts", () => {
  const taken = () => vi.fn(() => Promise.resolve({ error: null }));
  return {
    authClient: { signIn: { email: taken(), username: taken() }, signUp: { email: taken() } },
  };
});

beforeEach(() => {
  sessionStorage.clear();
  vi.clearAllMocks();
});

const typed = "Zx9-kq41";
const cover = () => page.getByRole("button", { name: "Открыть тетрадь" });
const heading = (name: string) => page.getByRole("heading", { name });
const button = (name: string) => page.getByRole("button", { name, exact: true });
const field = (label: string) => page.getByLabelText(label, { exact: true });

/** The address, and a button that mounts the screen anew, as a reload of the tab does. */
function Tab() {
  const [loads, setLoads] = useState(0);
  return (
    <>
      <SignIn key={loads} />
      <output data-testid="address">{useLocation().pathname}</output>
      <Button type="button" onClick={() => setLoads(loads + 1)}>
        Перезагрузить
      </Button>
    </>
  );
}

const open = (screen = <Tab />) => show(screen, { at: "/languages", seed: () => undefined });

/** The screen with the cover already seen in this tab. A picture takes `<SignIn />` alone. */
const openSheet = (screen?: ReactElement) => {
  sessionStorage.setItem("airepetitor.coverSeen", "1");
  open(screen);
};

it("shows the notebook cover, and opens it by itself after about 3 seconds", async () => {
  open();
  await expect.element(cover()).toBeVisible();
  for (const label of ["Bluepen", "Конспекты", "Уроки", "Тренажёр"])
    expect(cover().element().textContent).toContain(label);
  await new Promise((resolve) => setTimeout(resolve, 2000));
  await expect.element(cover()).toBeInTheDocument();
  await expect.element(cover(), { timeout: 3000 }).not.toBeInTheDocument();
});

it("opens the cover at once on a click, and not again after a reload of the tab", async () => {
  open();
  await cover().click();
  // The run asks for less motion (vitest.config.ts): no page turns.
  expect(cover().query()).toBeNull();
  await button("Перезагрузить").click();
  await expect.element(heading("Создать аккаунт")).toBeVisible();
  expect(cover().query()).toBeNull();
});

it("opens the cover on a key", async () => {
  open();
  await userEvent.keyboard("a");
  await expect.element(cover(), { timeout: 500 }).not.toBeInTheDocument();
});

it("turns the cover when motion is not reduced", async () => {
  const motion = (value: "reduce" | "no-preference") =>
    cdp().send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value }],
    });
  await motion("no-preference");
  onTestFinished(async () => {
    await motion("reduce");
  });
  open();
  await cover().click();
  expect(cover().element().className).toContain("animate-turn-cover");
  await expect.element(cover()).not.toBeInTheDocument();
});

it("shows «Вход» first where somebody signed in before", async () => {
  localStorage.setItem("airepetitor.signedIn", "1");
  openSheet();
  await expect.element(heading("Вход")).toBeVisible();
  expect(field("Имя").query()).toBeNull();
  await expect.element(field("Почта или логин")).toHaveAttribute("autocomplete", "username");
  await expect.element(field("Пароль")).toHaveAttribute("autocomplete", "current-password");
});

it("switches between the two forms by the link under the button", async () => {
  openSheet();
  await expect.element(heading("Создать аккаунт")).toBeVisible();
  await expect.element(field("Имя")).toHaveAttribute("autocomplete", "name");
  await expect.element(field("Почта")).toHaveAttribute("autocomplete", "username");
  await expect.element(field("Пароль")).toHaveAttribute("autocomplete", "new-password");
  await button("Уже есть аккаунт? Войти").click();
  await expect.element(heading("Вход")).toBeVisible();
  await button("Нет аккаунта? Создать").click();
  await expect.element(heading("Создать аккаунт")).toBeVisible();
  expect(document.body.textContent).not.toMatch(/Забыли пароль|услови/);
});

it("asks «Кто вы?» and sends nothing with no answer", async () => {
  openSheet();
  await expect.element(heading("Кто вы?")).toBeVisible();
  await button("Создать аккаунт").click();
  await expect.element(page.getByRole("alert")).toHaveTextContent("Обведите, кто вы");
  await expect.element(button("Репетитор")).toHaveFocus();
  expect(authClient.signUp.email).not.toHaveBeenCalled();
});

it("names the empty field, moves to it and sends nothing", async () => {
  openSheet();
  await button("Ученик").click();
  await button("Создать аккаунт").click();
  await expect.element(page.getByRole("alert")).toHaveTextContent("Впишите имя");
  await expect.element(field("Имя")).toHaveFocus();
  expect(authClient.signUp.email).not.toHaveBeenCalled();
});

it("keeps the role, the name and the email over a reload", async () => {
  openSheet();
  await button("Репетитор").click();
  await field("Имя").fill("Аня");
  await field("Почта").fill("anna@example.com");
  await button("Перезагрузить").click();
  await expect.element(field("Имя")).toHaveValue("Аня");
  await expect.element(field("Почта")).toHaveValue("anna@example.com");
  await expect.element(button("Репетитор")).toHaveAttribute("aria-pressed", "true");
});

it("leads a new «Репетитор» to the start of a Tutor", async () => {
  openSheet();
  await button("Репетитор").click();
  await field("Имя").fill("Анна");
  await field("Почта").fill("anna@example.com");
  await field("Пароль").fill(typed);
  await button("Создать аккаунт").click();
  await expect.element(page.getByTestId("address")).toMatchTextContent(/^\/tutor-start$/);
});

it("makes the account with «Имя» and opens the first page", async () => {
  openSheet();
  await button("Ученик").click();
  await field("Имя").fill("Аня");
  await field("Почта").fill("anna@example.com");
  await field("Пароль").fill(typed);
  await button("Создать аккаунт").click();
  await expect.element(page.getByTestId("address")).toMatchTextContent(/^\/$/);
  expect(authClient.signUp.email).toHaveBeenCalledWith({
    email: "anna@example.com",
    password: typed,
    name: "Аня",
    firstName: "Аня",
  });
});

it("shows the notebook cover over the sheet", async () => {
  // The cover that does nothing when it opens stays for the picture.
  show(
    <EntrySheet
      title="Вход"
      action="Войти"
      onSubmit={() => undefined}
      cover={<NotebookCover onOpen={() => undefined} />}
    >
      <EntryField id="email" label="Почта" />
    </EntrySheet>,
    { seed: () => undefined },
  );
  await matchScreen("notebook-cover");
});

it("shows the sheet «Создать аккаунт», with its strip clear of the text", async () => {
  openSheet(<SignIn />);
  await expect.element(heading("Создать аккаунт")).toBeVisible();
  const sheet = document.querySelector('[data-slot="entry-page"]')!;
  const strip = Number.parseFloat(getComputedStyle(sheet, "::before").width);
  const clear = sheet.getBoundingClientRect().left + strip;
  for (const part of sheet.querySelectorAll("h1, p, label, input, button"))
    expect(part.getBoundingClientRect().left).toBeGreaterThan(clear);
  await matchScreen("sign-up");
});

it("shows the sheet «Вход» with what is wrong", async () => {
  localStorage.setItem("airepetitor.signedIn", "1");
  openSheet(<SignIn />);
  await button("Войти").click();
  await expect.element(page.getByRole("alert")).toHaveTextContent("Впишите почту или логин");
  await matchScreen("sign-in");
});

it("takes the full width of a phone 360 px wide, with no strip", async () => {
  await page.viewport(360, 800);
  openSheet(<SignIn />);
  const sheet = document.querySelector('[data-slot="entry-page"]')!;
  expect(sheet.getBoundingClientRect().width).toBe(360);
  expect(getComputedStyle(sheet, "::before").content).toBe("none");
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360);
  await matchScreen("sign-up-phone", undefined, 360);
});
