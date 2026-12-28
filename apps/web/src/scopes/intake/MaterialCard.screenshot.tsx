import {
  getMaterialsGetDigestQueryKey,
  getMaterialsGetMaterialQueryKey,
  getMaterialsListMessagesQueryKey,
  getProfileMaterialsListMaterialsQueryKey,
} from "@airepetitor/contract/react-query";
import { expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type {
  Material,
  RuleCheckResult,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import {
  DIGEST,
  MATERIAL,
  MATERIAL_ID,
  MATERIAL_LIST,
  MESSAGES,
  PROFILE,
} from "../../screenshot/fixtures.ts";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { MaterialCard } from "./MaterialCard.tsx";

const FAILED: Material = {
  ...MATERIAL,
  status: "failed",
  errorReason: "Не получилось написать конспект. Нажмите «Повторить».",
};

/** The card of a Material; a ready one has its Digest. */
const card = (material = MATERIAL) =>
  show(<MaterialCard />, {
    at: `/profiles/${PROFILE.id}/materials/${MATERIAL_ID}`,
    route: "/profiles/:profileId/materials/:materialId",
    inProfile: { profile: PROFILE, materials: [] },
    // The Chat's key ends with the Material's status, then the state of its redo.
    seed: (put) => {
      put(getMaterialsGetMaterialQueryKey(MATERIAL_ID), material);
      const redo = material.redoState ? [material.redoState] : [];
      put([...getMaterialsListMessagesQueryKey(MATERIAL_ID), material.status, ...redo], MESSAGES);
      if (material.status === "digestReady")
        put(getMaterialsGetDigestQueryKey(MATERIAL_ID), DIGEST);
    },
  });

it("shows the lesson with its «Содержание» and «О материале» under it", async () => {
  card();
  await matchScreen("material-card");
});

it("goes to the part chosen in «Содержание» and highlights it", async () => {
  const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
  onTestFinished(() => void scroll.mockRestore());
  card();
  const item = page.getByRole("link", { name: "Неправильные глаголы" });
  await item.click();
  await expect.element(item).toHaveAttribute("aria-current", "location");
  expect(scroll.mock.contexts).toContain(document.getElementById("study-b2"));
});

it("keeps «О материале» closed under a ready lesson until the Learner opens it", async () => {
  card();
  const about = page.getByRole("button", { name: "О материале" });
  await expect.element(about).toHaveAttribute("aria-expanded", "false");
  await expect.element(page.getByText(/lesson-12\.pdf/)).not.toBeInTheDocument();
  await about.click();
  await expect.element(page.getByText("Статус: конспект готов")).toBeVisible();
  await expect.element(page.getByText(MESSAGES.items[0]!.text)).toBeVisible();
  await expect.element(page.getByText(/lesson-12\.pdf/)).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Удалить материал" })).toBeVisible();
});

it("opens the whole textbook by «Открыть учебник»", async () => {
  card();
  await expect
    .element(page.getByRole("link", { name: "Открыть учебник" }))
    .toHaveAttribute("href", `/profiles/${PROFILE.id}/textbook`);
});

it("opens «Словарь» by «Слова урока в словаре»", async () => {
  card();
  await expect
    .element(page.getByRole("link", { name: "Слова урока в словаре" }))
    .toHaveAttribute("href", `/profiles/${PROFILE.id}/dictionary`);
});

it("shows the status, the reason and «Повторить» at the top after a failure", async () => {
  card(FAILED);
  await expect.element(page.getByText("Статус: ошибка")).toBeVisible();
  await expect.element(page.getByText(FAILED.errorReason!)).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Повторить" })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Удалить материал" })).toBeVisible();
  // The error box stays inside its card: the same room on the left and on the right of it.
  const notice = page.getByRole("alert").element();
  const box = notice.getBoundingClientRect();
  const cardBox = notice.parentElement!.getBoundingClientRect();
  expect(cardBox.right - box.right).toBeCloseTo(box.left - cardBox.left);
  await matchScreen("material-card-failed");
});

const NO_LANGUAGE: Material = { ...MATERIAL, status: "noLanguage" };

it("says that nothing was found, with «Всё равно разобрать» and no error or «Повторить»", async () => {
  card(NO_LANGUAGE);
  await expect
    .element(
      page.getByText(
        "Не нашли здесь ничего по английскому. Конспекта нет, в «Словарь» и «Учебник» ничего не добавили.",
      ),
    )
    .toBeVisible();
  await expect.element(page.getByRole("button", { name: "Всё равно разобрать" })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Удалить материал" })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Повторить" })).not.toBeInTheDocument();
  await expect.element(page.getByRole("alert")).not.toBeInTheDocument();
  await expect.element(page.getByText(/^Статус:/)).not.toBeInTheDocument();
});

it("reads the material again after «Всё равно разобрать»", async () => {
  const presses: string[] = [];
  card(NO_LANGUAGE);
  const queued: Material = { ...NO_LANGUAGE, status: "queued" };
  // The press and the reads of the Material are answered; a read of the list of lessons waits.
  vi.stubGlobal("fetch", (url: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "POST") presses.push(String(url));
    else if (!String(url).includes(`/materials/${MATERIAL_ID}`))
      return new Promise<Response>(() => undefined);
    const body = String(url).includes("/messages") ? MESSAGES : queued;
    return Promise.resolve(Response.json(body));
  });

  await page.getByRole("button", { name: "Всё равно разобрать" }).click();

  await expect.element(page.getByText("Статус: идёт обработка")).toBeVisible();
  expect(presses).toHaveLength(1);
  expect(presses[0]).toContain(`/materials/${MATERIAL_ID}/analyze-anyway`);
});

it("shows why «Всё равно разобрать» was refused", async () => {
  const message = "Разобрать всё равно можно, только когда по языку ничего не нашли";
  card(NO_LANGUAGE);
  vi.stubGlobal("fetch", (_url: RequestInfo | URL, init?: RequestInit) =>
    init?.method === "POST"
      ? Promise.resolve(Response.json({ message }, { status: 409 }))
      : new Promise<Response>(() => undefined),
  );

  await page.getByRole("button", { name: "Всё равно разобрать" }).click();

  await expect.element(page.getByText(message)).toBeVisible();
});

it("shows «Содержание» above the lesson on a phone 360 px wide, with no sideways scroll", async () => {
  await page.viewport(360, 800);
  card();
  const contents = page.getByRole("navigation", { name: "Содержание" });
  await expect.element(contents).toBeVisible();
  const lesson = page.getByRole("article", { name: "Конспект" }).element();
  expect(contents.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(
    lesson.getBoundingClientRect().top,
  );
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360);
  await matchScreen("material-card-phone", undefined, 360);
});

it("reads the list of lessons while Processing still runs, so «Конспекты» shows the lesson", async () => {
  const reload = vi.fn();
  show(<MaterialCard />, {
    at: `/profiles/${PROFILE.id}/materials/${MATERIAL_ID}`,
    route: "/profiles/:profileId/materials/:materialId",
    inProfile: { profile: PROFILE, materials: [], reload },
    seed: (put) => {
      put(getMaterialsGetMaterialQueryKey(MATERIAL_ID), { ...MATERIAL, status: "processing" });
      put([...getMaterialsListMessagesQueryKey(MATERIAL_ID), "processing"], MESSAGES);
    },
  });
  await expect.poll(() => reload.mock.calls.length).toBe(1);
  await expect.element(page.getByText("Статус: идёт обработка")).toBeVisible();
});

it.each([
  {
    status: "uploading",
    question: "Удалить материал? Если он загружается в другой вкладке, загрузка остановится.",
  },
  { status: "processing", question: "Удалить материал вместе с конспектом?" },
  { status: "failed", question: "Удалить материал вместе с конспектом?" },
  { status: "noLanguage", question: "Удалить материал вместе с конспектом?" },
] as const)(
  "removes a material that is $status only after a yes to its question",
  async ({ status, question }) => {
    const ask = vi.fn(() => false);
    const removals: string[] = [];
    card({ ...MATERIAL, status });
    vi.stubGlobal("confirm", ask);
    // Only the removal is answered; a read of the Material waits.
    vi.stubGlobal("fetch", (url: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method !== "DELETE") return new Promise<Response>(() => undefined);
      removals.push(String(url));
      return Promise.resolve(new Response(null, { status: 204 }));
    });
    const button = page.getByRole("button", { name: "Удалить материал" });

    await button.click();
    expect(ask).toHaveBeenCalledWith(question);
    expect(removals).toEqual([]);

    ask.mockReturnValue(true);
    await button.click();
    await expect.poll(() => removals.length).toBe(1);
    expect(removals[0]).toContain("stopProcessing=true");
  },
);

const SECOND: Material = { ...MATERIAL, id: "m3", title: "Present Perfect" };

/** The card of the first of two ready lessons, both in the list of «Конспекты». */
const twoLessons = () =>
  show(<MaterialCard />, {
    at: `/profiles/${PROFILE.id}/materials/${MATERIAL_ID}`,
    route: "/profiles/:profileId/materials/:materialId",
    inProfile: { profile: PROFILE, materials: [] },
    seed: (put) => {
      put(getProfileMaterialsListMaterialsQueryKey(PROFILE.id), {
        items: [MATERIAL, SECOND].map(({ id, title }) => ({
          ...MATERIAL_LIST.items[0]!,
          id,
          title,
        })),
      });
      for (const m of [MATERIAL, SECOND]) {
        put(getMaterialsGetMaterialQueryKey(m.id), m);
        put([...getMaterialsListMessagesQueryKey(m.id), m.status], MESSAGES);
        put(getMaterialsGetDigestQueryKey(m.id), DIGEST);
      }
    },
  });

/** Scrolls down, then chooses a lesson in «Конспекты». The menu stays on the screen meanwhile. */
const chooseFromBelow = async ({ title }: Material) => {
  window.scrollTo(0, 300);
  expect(window.scrollY).toBeGreaterThan(0);
  // From the keyboard, so that no hover of the pointer closes the list that a click opens.
  (page.getByRole("button", { name: "Конспекты" }).element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  await page.getByRole("link", { name: new RegExp(title!) }).click();
};

/** Exactly one lesson is on the page, the one of the Material, and the page is at its start. */
const expectOnly = async ({ title }: Material) => {
  const lesson = page.getByRole("article", { name: "Конспект" });
  await expect.element(lesson.getByRole("heading", { name: title, level: 1 })).toBeVisible();
  expect(lesson.elements()).toHaveLength(1);
  expect(page.getByRole("button", { name: "О материале" }).elements()).toHaveLength(1);
  await expect.poll(() => window.scrollY).toBe(0);
};

it.each([1280, 360])(
  "shows only the chosen lesson, from its start, after each move, %i px wide",
  async (width) => {
    await page.viewport(width, 500);
    twoLessons();
    await expectOnly(MATERIAL);
    for (const lesson of [SECOND, MATERIAL, SECOND]) {
      await chooseFromBelow(lesson);
      await expectOnly(lesson);
    }
  },
);

it("reads the lesson again when its words are saved, so «Слова» shows the final list", async () => {
  card({ ...MATERIAL, textbookStatus: "pending" });
  const saved = { ...DIGEST, words: [{ word: "swim", translation: "плавать" }] };
  vi.stubGlobal("fetch", (url: RequestInfo | URL) => {
    const address = String(url);
    if (!address.includes(`/materials/${MATERIAL_ID}`))
      return new Promise<Response>(() => undefined);
    const body = address.includes("/messages")
      ? MESSAGES
      : address.includes("/digest")
        ? saved
        : { ...MATERIAL, textbookStatus: "done" };
    return Promise.resolve(Response.json(body));
  });
  // The translations of «Слова»; a hint over a word of the text holds one too.
  const translations = page.getByRole("definition");
  await expect.element(translations.first()).toHaveTextContent("ходить пешком");

  // The next read of the Material, after 5 s, finds the edit done: one word is left.
  await expect.element(translations, { timeout: 10_000 }).toHaveTextContent("плавать");
});

it("moves to the start when the Learner chooses the lesson that is open", async () => {
  await page.viewport(1280, 500);
  twoLessons();
  await expectOnly(MATERIAL);
  await chooseFromBelow(MATERIAL);
  await expectOnly(MATERIAL);
});

const REDO_QUESTION =
  "Сделать урок заново? Репетитор ещё раз прочитает файлы и заменит Конспект, вклад урока в «Учебник» и слова урока в «Словаре».";
const REDOING = "Делаю урок заново. Пока виден прежний Конспект.";

/** Answers the reads of the card with `material`, and keeps the address of each press. */
const answerAfterPress = (material: Material) => {
  const presses: string[] = [];
  vi.stubGlobal("fetch", (url: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "POST") presses.push(String(url));
    else if (!String(url).includes(`/materials/${MATERIAL_ID}`))
      return new Promise<Response>(() => undefined);
    const address = String(url);
    const body = address.includes("/messages")
      ? MESSAGES
      : address.includes("/digest")
        ? DIGEST
        : material;
    return Promise.resolve(Response.json(body));
  });
  return presses;
};

const openAbout = () => page.getByRole("button", { name: "О материале" }).click();
const redoButton = () => page.getByRole("button", { name: "Сделать заново" });

it("makes the lesson again for the Team only after a yes to the question", async () => {
  const ask = vi.fn(() => false);
  card();
  vi.stubGlobal("confirm", ask);
  const presses = answerAfterPress({ ...MATERIAL, redoState: "running" });
  await openAbout();

  await redoButton().click();
  expect(ask).toHaveBeenCalledWith(REDO_QUESTION);
  expect(presses).toEqual([]);

  ask.mockReturnValue(true);
  await redoButton().click();
  // The old lesson stays on the page under the message.
  await expect.element(page.getByText(REDOING)).toBeVisible();
  await expect.element(page.getByRole("article", { name: "Конспект" })).toBeVisible();
  await expect.element(redoButton()).not.toBeInTheDocument();
  expect(presses).toHaveLength(1);
  expect(presses[0]).toContain(`/team/materials/${MATERIAL_ID}/redo`);
});

it("offers no «Сделать заново» to an account that is not of the Team", async () => {
  show(<MaterialCard />, {
    at: `/profiles/${PROFILE.id}/materials/${MATERIAL_ID}`,
    route: "/profiles/:profileId/materials/:materialId",
    inProfile: { profile: PROFILE, materials: [] },
    // With no menu, the Team answer is not seeded: the card asks for it.
    inShell: false,
    seed: (put) => {
      put(getMaterialsGetMaterialQueryKey(MATERIAL_ID), MATERIAL);
      put([...getMaterialsListMessagesQueryKey(MATERIAL_ID), MATERIAL.status], MESSAGES);
      put(getMaterialsGetDigestQueryKey(MATERIAL_ID), DIGEST);
    },
  });
  vi.stubGlobal("fetch", () =>
    Promise.resolve(Response.json({ message: "Страница только для команды" }, { status: 403 })),
  );
  await openAbout();
  await expect.element(page.getByRole("button", { name: "Удалить материал" })).toBeVisible();
  await expect.element(redoButton()).not.toBeInTheDocument();
});

it.each(["pending", "failed"] as const)(
  "offers no «Сделать заново» while «Учебник» is %s",
  async (textbookStatus) => {
    card({ ...MATERIAL, textbookStatus });
    await openAbout();
    await expect.element(page.getByRole("button", { name: "Удалить материал" })).toBeVisible();
    await expect.element(redoButton()).not.toBeInTheDocument();
  },
);

it("says why the lesson cannot be made again instead of the button", async () => {
  const redoBlockedReason = "Сделать заново нельзя: исходный файл уже удалён.";
  card({ ...MATERIAL, redoBlockedReason });
  await openAbout();
  await expect.element(page.getByText(redoBlockedReason)).toBeVisible();
  await expect.element(redoButton()).not.toBeInTheDocument();
});

it("shows why the redo failed, with «Повторить» that continues it", async () => {
  const redoErrorReason = "Новый разбор получился неполным";
  card({ ...MATERIAL, redoState: "failed", redoErrorReason });
  const presses = answerAfterPress({ ...MATERIAL, redoState: "running" });
  await expect.element(page.getByText(redoErrorReason)).toBeVisible();

  await page.getByRole("button", { name: "Повторить" }).click();

  await expect.element(page.getByText(REDOING)).toBeVisible();
  await expect.element(page.getByText(redoErrorReason)).not.toBeInTheDocument();
  expect(presses).toHaveLength(1);
  expect(presses[0]).toContain(`/team/materials/${MATERIAL_ID}/redo`);
});

const RULE = DIGEST.blocks[0]!.rules[0]!;
const FIXED_RULE = "К правильному глаголу добавляют -ed.";

/** The paragraph of the first rule of the lesson. */
const rule = () => document.querySelector("#study-b1 p")!.textContent;

/**
 * The card, where «Здесь ошибка» answers `result`. The read of the lesson after a fix has the
 * fixed rule until the take-back. Keeps each press.
 */
const checkedCard = (result: RuleCheckResult) => {
  const presses: { url: string; body: unknown }[] = [];
  let fixed = false;
  card();
  vi.stubGlobal("fetch", (url: RequestInfo | URL, init?: RequestInit) => {
    const address = String(url);
    if (init?.method === "POST") {
      presses.push({ url: address, body: init.body && JSON.parse(init.body as string) });
      const back = address.includes("/take-back");
      fixed = !back && result.status === "fixed";
      return Promise.resolve(Response.json(back ? { status: "restored" } : result));
    }
    if (address.includes("/textbook")) return Promise.resolve(Response.json({ sections: [] }));
    const [first, ...others] = DIGEST.blocks;
    return Promise.resolve(
      Response.json(
        fixed
          ? {
              ...DIGEST,
              blocks: [{ ...first!, rules: [FIXED_RULE] }, ...others],
              openFixes: { b1: "c1" },
            }
          : DIGEST,
      ),
    );
  });
  return presses;
};

const pressCheck = async () => {
  await page.getByRole("button", { name: "Здесь ошибка" }).first().click();
  await page.getByRole("button", { name: "Проверить" }).click();
};

it("shows the fixed rule and what changed, and the old rule after «Вернуть, как было»", async () => {
  const presses = checkedCard({
    status: "fixed",
    text: "Окончание получают только правильные глаголы.",
    changes: [{ before: RULE, after: FIXED_RULE }],
    checkId: "c1",
  });
  await pressCheck();

  await expect.element(page.getByText("Что изменилось")).toBeVisible();
  await expect.element(page.getByText(`Было: ${RULE}`)).toBeVisible();
  await expect.poll(rule).toBe(FIXED_RULE);
  expect(presses[0]!.url).toContain(`/profiles/${PROFILE.id}/rule-checks`);
  expect(presses[0]!.body).toEqual({ materialId: MATERIAL_ID, blockId: "b1" });

  await page.getByRole("button", { name: "Вернуть, как было" }).click();

  await expect.element(page.getByText("Вернули старый текст.")).toBeVisible();
  await expect.poll(rule).toBe(RULE);
  expect(presses[1]!.url).toContain(`/profiles/${PROFILE.id}/rule-checks/c1/take-back`);
});

it.each([
  { status: "right", text: "Правило верное: так и говорят.", retry: 0 },
  { status: "failed", text: "Проверить не получилось. Правило осталось прежним.", retry: 1 },
  { status: "limit", text: "Сегодня проверок больше нет. Попробуйте завтра.", retry: 0 },
] as const)(
  "keeps the rule of «Конспект» after the answer «$status»",
  async ({ status, text, retry }) => {
    checkedCard({ status, text, changes: [] });
    await pressCheck();

    await expect.element(page.getByText(text)).toBeVisible();
    expect(page.getByRole("button", { name: "Повторить" }).elements()).toHaveLength(retry);
    expect(rule()).toBe(RULE);
  },
);
