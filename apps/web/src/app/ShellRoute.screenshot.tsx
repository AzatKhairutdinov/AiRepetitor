import { Link, useLocation, useNavigate } from "react-router";
import { expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { Button } from "@/components/ui/button.tsx";
import { Card } from "@/components/ui/card.tsx";
import { Text } from "@/components/ui/text.tsx";
import { PROFILE } from "../screenshot/fixtures.ts";
import { show } from "../screenshot/harness.tsx";

// How a page opens under the shell. The tests take no picture: they read the place of the page.

const home = `/profiles/${PROFILE.id}`;

/** A tall screen for every address: it names the address, and at its end leads on and back. */
function StandIn() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  return (
    <main className="flex h-500 flex-col justify-between">
      <Text>Адрес: {pathname}</Text>
      <div>
        <Link to={`${home}/dictionary`}>Слова урока в словаре</Link>
        <Link to={`${home}/textbook/t1`}>Открыть правило</Link>
        <Button type="button" onClick={() => void navigate(-1)}>
          Вернуться
        </Button>
      </div>
    </main>
  );
}

const open = () => show(<StandIn />, { inShell: true, at: home, seed: () => undefined });

/** Opens a list of the menu from the keyboard, so that no hover of the pointer closes it. */
const openList = async (name: string) => {
  (page.getByRole("button", { name }).element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
};

const scrollDown = () => {
  window.scrollTo(0, document.documentElement.scrollHeight);
  expect(window.scrollY).toBeGreaterThan(0);
};

const expectAt = (pathname: string) =>
  expect.element(page.getByText(`Адрес: ${pathname}`, { exact: true })).toBeInTheDocument();

/** Scrolls down, makes the move and expects the new page at its start. */
const move = async (to: string, go: () => Promise<void>) => {
  scrollDown();
  await go();
  await expectAt(to);
  await expect.poll(() => window.scrollY).toBe(0);
};

const follow = (name: string) => page.getByRole("link", { name, exact: true }).click();

it("gives a card on the sheet of a phone 360 px wide the room its words need", async () => {
  await page.viewport(360, 800);
  show(
    <main className="flex flex-col">
      <Card>Карточка</Card>
    </main>,
    { inShell: true, at: home, seed: () => undefined },
  );
  const card = page.getByText("Карточка", { exact: true });
  await expect.poll(() => card.element().getBoundingClientRect().width).toBe(312);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360);
});

it("opens each new page from its start", async () => {
  open();
  await expectAt(home);
  await move(`${home}/textbook`, () => follow("Учебник"));
  await move(`${home}/textbook/t1`, () => follow("Открыть правило"));
  await move(`${home}/dictionary`, () => follow("Словарь"));
  await move("/account", async () => {
    await openList("Мой профиль");
    await follow("Мои данные");
  });
  // A link on the page itself, far down it.
  await move(`${home}/dictionary`, () => follow("Слова урока в словаре"));
});

it("does not move the page after «Назад»: the browser keeps the place", async () => {
  open();
  await expectAt(home);
  await move(`${home}/dictionary`, () => follow("Словарь"));
  scrollDown();
  const scroll = vi.spyOn(window, "scrollTo");
  onTestFinished(() => void scroll.mockRestore());
  await page.getByRole("button", { name: "Вернуться" }).click();
  await expectAt(home);
  expect(scroll).not.toHaveBeenCalled();
});
