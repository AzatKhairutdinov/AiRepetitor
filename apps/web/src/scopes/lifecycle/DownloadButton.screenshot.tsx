import {
  getProfileMaterialsListMaterialsQueryKey,
  getProfilesGetDictionaryQueryKey,
  getProfilesGetTextbookQueryKey,
} from "@airepetitor/contract/react-query";
import type { ComponentProps } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { DICTIONARY, PROFILE } from "../../screenshot/fixtures.ts";
import { show } from "../../screenshot/harness.tsx";
import { DownloadButton } from "./index.ts";

// What a press of «Скачать» or «Скачать всё» does in a browser. The tests take no picture: they make
// real files.

type Target = ComponentProps<typeof DownloadButton>["target"];

const NOTEBOOK = { id: PROFILE.id, language: PROFILE.language, name: "Английский" };
const OTHER = { id: "p2", language: "es" as const, name: "Испанский" };

/** The fetch of the browser, taken before a test puts its own in its place: it reads the fonts. */
const browserFetch = window.fetch.bind(window);

/** A notebook with words only, so the other parts are empty. */
const READS: [end: string, answer: object][] = [
  ["/dictionary", DICTIONARY],
  ["/textbook", { sections: [] }],
  ["/materials", { items: [] }],
];

/** Answers the reads of a notebook after `before`, which may also fail them. */
const serve = (before: () => Promise<void> = () => Promise.resolve()) =>
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const read = READS.find(([end]) => String(input).endsWith(end));
    if (!read) return browserFetch(input, init);
    await before();
    return Response.json(read[1]);
  });

/** Draws the button and keeps the files that it saves. */
function draw(target: Target) {
  const saved: { name: string; url: string }[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    saved.push({ name: this.download, url: this.href });
  });
  show(<DownloadButton target={target} />, {
    seed: (put) => {
      for (const id of [NOTEBOOK.id, OTHER.id]) {
        put(getProfilesGetDictionaryQueryKey(id), DICTIONARY);
        put(getProfilesGetTextbookQueryKey(id), { sections: [] });
        put(getProfileMaterialsListMaterialsQueryKey(id), { items: [] });
      }
    },
  });
  return saved;
}

const button = (name: string) => page.getByRole("button", { name });

/** Waits for the one file and reads how it starts: making it takes a while at first. */
async function expectFile(saved: { name: string; url: string }[], name: string) {
  await expect.poll(() => saved.length, { timeout: 20_000 }).toBe(1);
  expect(saved[0]!.name).toBe(name);
  const file = await (await browserFetch(saved[0]!.url)).text();
  expect(file.slice(0, 5)).toBe("%PDF-");
}

afterEach(() => {
  vi.restoreAllMocks();
});

it("makes a file and says «Готовим файл…» meanwhile", async () => {
  let answer = () => {};
  const gate = new Promise<void>((resolve) => (answer = resolve));
  serve(() => gate);
  const saved = draw({ part: "dictionary", notebook: NOTEBOOK });
  await button("Скачать").click();
  await expect.element(button("Готовим файл…")).toHaveAttribute("aria-disabled", "true");
  await expect.element(page.getByRole("status")).toHaveTextContent("Готовим файл…");
  // A second press while the file is made does nothing.
  (button("Готовим файл…").element() as HTMLElement).click();
  answer();
  await expectFile(saved, "Bluepen, Английский, Словарь.pdf");
  await expect.element(button("Скачать")).toBeInTheDocument();
}, 30_000);

it("makes the file on the page where a worker cannot", async () => {
  serve();
  vi.stubGlobal(
    "Worker",
    class {
      onerror?: () => void;
      postMessage() {
        setTimeout(() => this.onerror?.());
      }
      terminate() {}
    },
  );
  const saved = draw({ part: "dictionary", notebook: NOTEBOOK });
  await button("Скачать").click();
  await expectFile(saved, "Bluepen, Английский, Словарь.pdf");
}, 30_000);

it("says why there is no file and makes it at «Повторить»", async () => {
  let down = true;
  serve(async () => {
    if (down) throw new TypeError("offline");
  });
  const saved = draw({ part: "dictionary", notebook: NOTEBOOK });
  await button("Скачать").click();
  await expect
    .element(page.getByText("Не удалось подготовить файл."), { timeout: 10_000 })
    .toBeInTheDocument();
  expect(saved).toEqual([]);
  down = false;
  await button("Повторить").click();
  await expectFile(saved, "Bluepen, Английский, Словарь.pdf");
  expect(page.getByText("Не удалось подготовить файл.").query()).toBeNull();
}, 40_000);

it("asks «Какую тетрадь скачать?» when more than one can give a file", async () => {
  serve();
  const saved = draw({ part: "notebook", notebooks: [NOTEBOOK, OTHER] });
  await button("Скачать всё").click();
  const dialog = page.getByRole("dialog", { name: "Какую тетрадь скачать?" });
  await expect.element(dialog.getByRole("button", { name: "Английский" })).toBeInTheDocument();
  await dialog.getByRole("button", { name: "Испанский" }).click();
  await expectFile(saved, "Bluepen, Испанский.pdf");
}, 30_000);
