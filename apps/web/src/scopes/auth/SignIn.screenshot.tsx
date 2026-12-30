import { type ReactElement, useState, useSyncExternalStore } from "react";
import { useLocation } from "react-router";
import { beforeEach, expect, it, type Mock, onTestFinished, vi } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { EntryField, EntrySheet } from "@/components/kit/entry-sheet.tsx";
import { NotebookCover } from "@/components/kit/notebook-cover.tsx";
import { Button } from "@/components/ui/button.tsx";
import { App } from "../../app/App.tsx";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { authClient } from "./auth.ts";
import { entryRoutes } from "./routes.tsx";
import { SignIn } from "./SignIn.tsx";

// The auth client keeps the `fetch` it started with, so the test stands in for the client itself.
vi.mock("./auth.ts", () => {
  const taken = () => vi.fn(() => Promise.resolve({ error: null }));
  return {
    authClient: { signIn: { email: taken(), username: taken() }, signUp: { email: taken() } },
  };
});

/** The session of the tab. A test starts it, as the auth client does after a sign-up. */
let account: object | null = null;
const listeners = new Set<() => void>();
const startSession = () => {
  account = {};
  for (const tell of listeners) tell();
};
const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => listeners.delete(tell);
};
const useTestSession = () => ({
  data: useSyncExternalStore(subscribe, () => account),
  isPending: false,
});

beforeEach(() => {
  account = null;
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

/** The session gate with the entry addresses, and the address. */
function Gate() {
  return (
    <>
      <App
        routes={[...entryRoutes, { path: "*", element: <p>Главная</p> }]}
        useSession={useTestSession}
        signIn={<SignIn />}
      />
      <output data-testid="address">{useLocation().pathname}</output>
    </>
  );
}

const open = (screen = <Tab />, at = "/languages") => show(screen, { at, seed: () => undefined });

/** The screen with the cover already seen in this tab. A picture takes `<SignIn />` alone. */
const openSheet = (screen?: ReactElement, at?: string) => {
  sessionStorage.setItem("airepetitor.coverSeen", "1");
  open(screen, at);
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

it.each([
  ["/sign-in", "Вход"],
  ["/sign-up", "Создать аккаунт"],
  ["/sign-up/tutor", "Создать аккаунт"],
])("shows the cover and then the form of the address %s", async (at, title) => {
  // The mark of this browser would show «Вход», so the address must win over it.
  if (title !== "Вход") localStorage.setItem("airepetitor.signedIn", "1");
  open(<Gate />, at);
  await cover().click();
  await expect.element(heading(title)).toBeVisible();
});

it("has «Репетитор» chosen at «/sign-up/tutor», over the saved answer", async () => {
  localStorage.setItem("airepetitor.signIn.role", "learner");
  openSheet(<Gate />, "/sign-up/tutor");
  await expect.element(button("Репетитор")).toHaveAttribute("aria-pressed", "true");
  await expect.element(button("Ученик")).toHaveAttribute("aria-pressed", "false");
});

it.each(["/sign-in", "/sign-up", "/sign-up/tutor"])(
  "leads a signed-in person from %s to the main address",
  async (at) => {
    startSession();
    openSheet(<Gate />, at);
    await expect.element(page.getByTestId("address")).toMatchTextContent(/^\/$/);
  },
);

/** Fills «Создать аккаунт», but for «Кто вы?», and sends it. */
async function sendSignUp() {
  await field("Имя").fill("Анна");
  await field("Почта").fill("anna@example.com");
  await field("Пароль").fill(typed);
  await button("Создать аккаунт").click();
}

it("keeps the step of a new Tutor when the session comes after the answer", async () => {
  openSheet(<Gate />, "/sign-up/tutor");
  await sendSignUp();
  await expect.element(page.getByTestId("address")).toMatchTextContent(/^\/tutor-start$/);
  startSession();
  await expect.element(page.getByText("Главная")).toBeVisible();
  await expect.element(page.getByTestId("address")).toMatchTextContent(/^\/tutor-start$/);
});

it.each([
  ["/sign-up/tutor", "Репетитор", /^\/tutor-start$/],
  ["/sign-up", "Ученик", /^\/$/],
])(
  "opens the right page from %s when the session comes before the answer",
  async (at, role, then) => {
    const signUp = authClient.signUp.email as unknown as Mock<() => Promise<{ error: null }>>;
    signUp.mockImplementationOnce(async () => {
      startSession();
      // The gate draws the route table, and the redirect runs, before the answer comes.
      await expect.element(page.getByTestId("address")).toMatchTextContent(/^\/$/);
      return { error: null };
    });
    openSheet(<Gate />, at);
    await button(role).click();
    await sendSignUp();
    await expect.element(page.getByTestId("address")).toMatchTextContent(then);
    expect(signUp).toHaveBeenCalledOnce();
  },
);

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
