// What a tapped word of «Конспект» or «Учебник» does in a browser. These tests take no pictures.
import { beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { Pen } from "@/components/kit/pen.tsx";
import { Button } from "@/components/ui/button.tsx";
import { show } from "../../screenshot/harness.tsx";
import { Target, TargetLanguageProvider, WordSource } from "./target.tsx";

const ANSWER = {
  state: "translated",
  shown: "pongo",
  base: "ponerse",
  translation: "приняться, начать",
  formNote: "настоящее время, я",
  inDictionary: false,
};

const followed = vi.fn<() => void>();

beforeEach(() => followed.mockClear());

/** Answers the calls of the window and keeps the body of each. */
function api(
  translations: unknown[],
  added: () => Response = () => Response.json({ wordId: "w1" }),
) {
  const calls: { url: string; body: unknown }[] = [];
  vi.stubGlobal("fetch", async (url: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
    if (!String(url).endsWith("/words/translate")) return added();
    return Response.json(await (translations.length > 1 ? translations.shift() : translations[0]));
  });
  return calls;
}

const lesson = ({ text = "Me pongo a leer", cyrillic = false } = {}) =>
  show(
    <TargetLanguageProvider cyrillic={cyrillic} profileId="p1">
      <WordSource materialId="m1">
        <Pen>
          <div className="flex flex-col items-start gap-6 p-6">
            <p>Пустое место</p>
            <p>
              <Target text={text} line={{ translation: "Принимаюсь читать" }} />
            </p>
            <a
              href="#more"
              onClick={(event) => {
                event.preventDefault();
                followed();
              }}
            >
              <Target text="enlace" />
            </a>
            <Button onClick={followed}>
              <Target text="boton" />
            </Button>
          </div>
        </Pen>
      </WordSource>
    </TargetLanguageProvider>,
    { seed: () => undefined },
  );

const word = (text: string) =>
  [...document.querySelectorAll<HTMLElement>('[data-slot="word"]')].find(
    (element) => element.textContent === text,
  )!;
const tap = (text: string) => userEvent.click(word(text));
const panel = (text: string) => page.getByRole("dialog", { name: `Перевод слова «${text}»` });
const noWindow = () => expect.element(page.getByRole("dialog")).not.toBeInTheDocument();

it("shows «Перевожу…», then the base form, its translation and the tapped form", async () => {
  let answer!: (value: unknown) => void;
  const calls = api([new Promise((resolve) => (answer = resolve))]);
  lesson();

  await tap("pongo");
  await expect.element(panel("pongo").getByText("Перевожу…")).toBeVisible();
  answer(ANSWER);

  await expect.element(panel("pongo").getByText("ponerse")).toBeVisible();
  await expect.element(panel("pongo")).toMatchTextContent("ponerse — приняться, начать");
  await expect.element(panel("pongo")).toMatchTextContent("«pongo» — настоящее время, я");
  expect(calls).toEqual([
    {
      url: expect.stringContaining("/profiles/p1/words/translate"),
      body: {
        materialId: "m1",
        translation: "Принимаюсь читать",
        phrase: "Me pongo a leer",
        position: 1,
      },
    },
  ]);
});

it("shows the article of the base form", async () => {
  api([{ state: "translated", shown: "casas", base: "casa", article: "la", translation: "дом" }]);
  lesson({ text: "las casas" });
  await tap("casas");
  await expect.element(panel("casas")).toMatchTextContent("la casa — дом");
});

it("adds the word with «В словарь» and then says «Уже в словаре»", async () => {
  const calls = api([ANSWER]);
  lesson();
  await tap("pongo");

  await panel("pongo").getByRole("button", { name: "В словарь" }).click();

  await expect.element(panel("pongo").getByText("Уже в словаре")).toBeVisible();
  await expect.element(page.getByRole("button", { name: "В словарь" })).not.toBeInTheDocument();
  expect(calls[1]!.url).toContain("/profiles/p1/dictionary/words");
  expect(calls[1]!.body).toEqual(calls[0]!.body);
});

it("shows no button for a word that «Словарь» already has", async () => {
  api([{ ...ANSWER, inDictionary: true }]);
  lesson();
  await tap("pongo");
  await expect.element(panel("pongo").getByText("Уже в словаре")).toBeVisible();
  await expect.element(page.getByRole("button", { name: "В словарь" })).not.toBeInTheDocument();
});

it("says why a word was not added and keeps «В словарь»", async () => {
  api([ANSWER], () => Response.json({}, { status: 404 }));
  lesson();
  await tap("pongo");

  await panel("pongo").getByRole("button", { name: "В словарь" }).click();

  await expect
    .element(panel("pongo").getByRole("alert"))
    .toHaveTextContent("Не получилось добавить слово в «Словарь».");
  await expect.element(panel("pongo").getByRole("button", { name: "В словарь" })).toBeEnabled();
});

it("shows «Не удалось перевести» and asks again with «Повторить»", async () => {
  const calls = api([{ state: "failed", shown: "pongo", text: "Не удалось перевести" }, ANSWER]);
  lesson();
  await tap("pongo");
  await expect.element(panel("pongo").getByText("Не удалось перевести")).toBeVisible();

  await panel("pongo").getByRole("button", { name: "Повторить" }).click();

  await expect.element(panel("pongo")).toMatchTextContent("приняться, начать");
  expect(calls).toHaveLength(2);
});

it("shows the usual meaning with no button «В словарь»", async () => {
  api([{ state: "usual", shown: "pongo", base: "poner", translation: "класть" }]);
  lesson();
  await tap("pongo");
  await expect.element(panel("pongo")).toMatchTextContent("Обычное значение: класть");
  await expect.element(page.getByRole("button", { name: "В словарь" })).not.toBeInTheDocument();
});

it("opens no window on a Russian word", async () => {
  lesson({ text: "Слово casa значит дом" });
  const words = [...document.querySelectorAll('[data-slot="word"]')].map((w) => w.textContent);
  expect(words).toEqual(["casa", "enlace", "boton"]);
});

it("closes on Escape and on a tap elsewhere, and moves to another word", async () => {
  api([ANSWER]);
  lesson();

  await tap("pongo");
  await expect.element(panel("pongo")).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await noWindow();
  expect(document.activeElement).toBe(word("pongo"));

  await tap("pongo");
  await expect.element(panel("pongo")).toBeVisible();
  await tap("leer");
  await expect.element(panel("leer")).toBeVisible();
  await expect.element(panel("pongo")).not.toBeInTheDocument();

  await page.getByText("Пустое место").click();
  await noWindow();

  // A second tap on the word closes its window.
  await tap("pongo");
  await expect.element(panel("pongo")).toBeVisible();
  await tap("pongo");
  await noWindow();
});

it("opens the window of a word in focus with Enter and with Space", async () => {
  api([ANSWER]);
  lesson();
  for (const key of ["{Enter}", " "]) {
    word("pongo").focus();
    await userEvent.keyboard(key);
    await expect.element(panel("pongo")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await noWindow();
  }
});

it("does only what a link or a button does for a word inside it", async () => {
  const calls = api([ANSWER]);
  lesson();
  await tap("enlace");
  await tap("boton");
  expect(followed).toHaveBeenCalledTimes(2);
  await noWindow();
  expect(calls).toEqual([]);
});

it("draws on a tap while the pen is held, and opens no window", async () => {
  const calls = api([ANSWER]);
  lesson();
  await page.getByRole("button", { name: "Взять ручку" }).click();

  // The drawing lies over the word, so the pointer must not wait for the word itself.
  await userEvent.click(word("pongo"), { force: true });

  expect(document.querySelector('[data-slot="ink"] path')).not.toBeNull();
  await noWindow();
  expect(calls).toEqual([]);
});

it("keeps a selection of text and opens no window", async () => {
  const calls = api([ANSWER]);
  lesson();
  window.getSelection()!.selectAllChildren(word("pongo"));

  word("pongo").click();

  expect(window.getSelection()!.toString()).toBe("pongo");
  await noWindow();
  expect(calls).toEqual([]);
  window.getSelection()!.removeAllRanges();
});

it("shows the words of the window in Cyrillic for a Serbian profile in Cyrillic", async () => {
  const calls = api([
    { state: "translated", shown: "kući", base: "kuća", translation: "дом", inDictionary: false },
  ]);
  lesson({ text: "Idem kući", cyrillic: true });

  await tap("кући");

  await expect.element(panel("кући")).toMatchTextContent("кућа — дом");
  await expect.element(panel("кући")).toMatchTextContent("«кући» — форма этого слова");
  expect(calls[0]!.body).toMatchObject({ phrase: "Idem kući", position: 1 });
});

it("keeps the window on the screen and off the word on a phone", async () => {
  await page.viewport(360, 800);
  api([ANSWER]);
  lesson();
  await tap("leer");
  await expect.element(panel("leer")).toMatchTextContent("приняться, начать");
  await expect
    .poll(() => {
      const box = panel("leer").element().getBoundingClientRect();
      const tapped = word("leer").getBoundingClientRect();
      const onScreen = box.left >= 0 && box.right <= 360 && box.top >= 0 && box.bottom <= 800;
      return onScreen && (box.top >= tapped.bottom || box.bottom <= tapped.top);
    })
    .toBe(true);
});
