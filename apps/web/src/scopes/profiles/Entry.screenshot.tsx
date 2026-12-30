// The entry steps of a new Learner against a fake server: what each step shows and saves, and where
// a person who comes back lands.
import { UNSUPPORTED_FORMAT } from "@airepetitor/formats";
import { Route, Routes, useLocation } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type {
  Material,
  Onboarding,
  Profile,
} from "../../../../../libs/contract/src/client/api.schemas.ts";
import { LANGUAGES, MATERIAL, PROFILE, PROFILES } from "../../screenshot/fixtures.ts";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { REASONS, UPLOAD_INTERRUPTED } from "../intake/index.ts";
import { EntryGate } from "./EntryGate.tsx";

/** What the fake server holds, and what the pages asked it. */
interface Account {
  onboarding: Onboarding | null;
  profiles: Profile[];
  material: Material | null;
  calls: string[];
  /** A call named here is refused once, with this status. */
  refuse: Record<string, number>;
}

const REFUSED = "Сервер занят, повторите позже.";
const OFFERED = { items: [...LANGUAGES.items, { code: "sr", name: "Сербский" }] };
const SPANISH = PROFILES.items[1]!;

/** The first lesson of the account, in the state a test gives it. */
const lesson = (state: Partial<Material> = {}): Material => ({
  ...MATERIAL,
  profileId: SPANISH.id,
  status: "processing",
  ...state,
});

function serve(start: Partial<Account> = {}) {
  const account: Account = {
    onboarding: null,
    profiles: [],
    material: null,
    calls: [],
    refuse: {},
    ...start,
  };

  function answer(method: string, path: string, body: unknown): [number, unknown?] {
    const missing: [number, unknown] = [404, { message: "Не найдено" }];
    if (path === "/languages") return [200, OFFERED];
    if (path === "/onboarding") {
      if (method === "PUT") account.onboarding = body as Onboarding;
      return account.onboarding ? [200, account.onboarding] : missing;
    }
    if (path === "/profiles") {
      if (method === "GET") return [200, { ...PROFILES, items: account.profiles }];
      const made = { ...SPANISH, ...(body as Partial<Profile>) };
      account.profiles.push(made);
      return [201, made];
    }
    if (path.endsWith("/materials") && method === "POST") {
      const { sources } = body as { sources: { fileName: string }[] };
      account.material = lesson({
        status: "uploading",
        sources: sources.map((s, i) => ({ ...MATERIAL.sources[0]!, ...s, id: `s${i + 1}` })),
      });
      const uploads = sources.map((_, i) => ({
        sourceId: `s${i + 1}`,
        url: `https://storage.test/${i}`,
        headers: {},
        multipart: false,
      }));
      return [201, { material: account.material, uploads }];
    }
    if (method === "DELETE") {
      account.material = null;
      return [204];
    }
    if (!account.material) return missing;
    // «Повторить», «Всё равно разобрать» and the confirm put the lesson in work.
    if (method === "POST")
      account.material = { ...account.material, status: "processing", errorReason: undefined };
    return [200, account.material];
  }

  vi.stubGlobal("fetch", (url: RequestInfo | URL, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const call = `${method} ${String(url)}`;
    account.calls.push(call);
    const refusal = account.refuse[call];
    delete account.refuse[call];
    const [status, body] = refusal
      ? [refusal, { message: REFUSED }]
      : answer(method, String(url), init?.body ? JSON.parse(String(init.body)) : undefined);
    return Promise.resolve(
      body === undefined ? new Response(null, { status }) : Response.json(body, { status }),
    );
  });
  return account;
}

/** The storage of the files: it takes each one at once, or never answers. */
function storage(answer: "takes" | "holds") {
  vi.stubGlobal(
    "XMLHttpRequest",
    class extends XMLHttpRequest {
      override send() {
        if (answer === "holds") return;
        setTimeout(() => {
          Object.defineProperties(this, { readyState: { value: 4 }, status: { value: 200 } });
          this.getResponseHeader = () => '"etag"';
          this.onload?.(new ProgressEvent("load"));
        });
      }
    },
  );
}

function Opened() {
  return <p>Открыт урок {useLocation().pathname}</p>;
}

/** The first page of the app behind the gate, and the page of a lesson. */
const open = () =>
  show(
    <Routes>
      <Route
        path="/"
        element={
          <EntryGate>
            <p>Обычная страница</p>
          </EntryGate>
        }
      />
      <Route path="/profiles/:profileId/materials/:materialId" element={<Opened />} />
    </Routes>,
    { seed: () => undefined },
  );

const button = (name: string) => page.getByRole("button", { name });
const heading = (name: string) => page.getByRole("heading", { name });
const LANGUAGE_STEP = "Какой язык вы учите?";
const FILES_STEP = "Добавьте первый урок";
const WAIT_STEP = "Готовим урок";
const OPENED = `Открыт урок /profiles/${SPANISH.id}/materials/${MATERIAL.id}`;

const pdf = (name = "a.pdf") => new File(["x"], name, { type: "application/pdf" });
const pick = (file: File) => userEvent.upload(page.getByLabelText("Выбрать файлы"), file);

/** The files step of an account that chose Spanish before. */
async function filesStep(start: Partial<Account> = {}) {
  const account = serve({ onboarding: { step: "first", language: "es" }, ...start });
  open();
  await expect.element(heading(FILES_STEP)).toBeVisible();
  return account;
}

const sent = (status: Partial<Material> = {}): Partial<Account> => ({
  onboarding: { step: "wait", language: "es", materialId: MATERIAL.id },
  profiles: [SPANISH],
  material: lesson(status),
});

const calls = (account: Account, call: string) => account.calls.filter((c) => c === call);
const MAKE_PROFILE = "POST /profiles";
const MAKE_LESSON = `POST /profiles/${SPANISH.id}/materials`;
const CONFIRM = `POST /materials/${MATERIAL.id}/uploaded`;

describe("who sees the steps", () => {
  it("shows the language step to an account with no saved step and no language", async () => {
    serve();
    open();
    await expect.element(heading(LANGUAGE_STEP)).toBeVisible();
    await expect.element(page.getByText("Обычная страница")).not.toBeInTheDocument();
  });

  it("shows a step that is not finished, also to an account with a language", async () => {
    serve({ onboarding: { step: "lang" }, profiles: [PROFILE] });
    open();
    await expect.element(heading(LANGUAGE_STEP)).toBeVisible();
  });

  it.each<{ account: string; start: Partial<Account> }>([
    { account: "a finished step", start: { onboarding: { step: "finished" } } },
    { account: "a language and no saved step", start: { profiles: [PROFILE] } },
  ])("shows the page of today to an account with $account", async ({ start }) => {
    serve(start);
    open();
    await expect.element(page.getByText("Обычная страница")).toBeVisible();
  });

  it("offers «Повторить» when the saved step of a new account cannot be read", async () => {
    serve({ refuse: { "GET /onboarding": 500 } });
    open();
    await expect
      .element(page.getByText("Не удалось узнать, с чего начать: нет связи с сервером."))
      .toBeVisible();
    await button("Повторить").click();
    await expect.element(heading(LANGUAGE_STEP)).toBeVisible();
  });
});

describe("the language step", () => {
  it("offers five languages with a tick, and keeps the chosen one in the saved step", async () => {
    const account = serve();
    open();
    await expect.element(button("Испанский")).toBeVisible();
    expect(
      page
        .getByRole("list")
        .getByRole("button")
        .elements()
        .map((e) => e.textContent),
    ).toEqual(["Испанский", "Английский", "Сербский", "Французский", "Немецкий"]);
    await expect.element(page.getByText("1 из 2")).toBeVisible();
    await expect.element(button("Выйти")).toBeVisible();

    await button("Дальше").click();
    await expect.element(page.getByText("Выберите язык", { exact: true })).toBeVisible();

    await button("Испанский").click();
    await expect.element(button("Испанский")).toHaveAttribute("aria-pressed", "true");
    await button("Дальше").click();
    await expect.element(heading(FILES_STEP)).toBeVisible();
    expect(account.onboarding).toEqual({ step: "first", language: "es" });
    // The language gets its profile only with the first files.
    expect(calls(account, MAKE_PROFILE)).toHaveLength(0);
  });

  it("draws the chosen language", async () => {
    serve();
    open();
    await button("Испанский").click();
    await expect.element(button("Испанский")).toHaveAttribute("aria-pressed", "true");
    await matchScreen("entry-language");
    await matchScreen("entry-language-phone", page.getByTestId("screen"), 360);
  });

  it("stays with a reason and «Повторить» when the choice cannot be saved", async () => {
    serve();
    open();
    await button("Испанский").click();
    // Every try of the save fails.
    const fetched = window.fetch;
    let down = true;
    vi.stubGlobal("fetch", (url: RequestInfo | URL, init?: RequestInit) =>
      down && init?.method === "PUT" ? Promise.reject(new Error("offline")) : fetched(url, init),
    );
    await button("Дальше").click();
    await expect
      .element(
        page.getByText("Не удалось сохранить выбор: нет связи с сервером. Нажмите «Повторить»."),
        { timeout: 10_000 },
      )
      .toBeVisible();

    down = false;
    await button("Повторить").click();
    await expect.element(heading(FILES_STEP)).toBeVisible();
  }, 20_000);
});

describe("the files step", () => {
  it("asks for a file, shows why one is refused and removes it", async () => {
    const account = await filesStep();
    await expect.element(page.getByText("2 из 2")).toBeVisible();
    await expect.element(button("Выйти")).toBeVisible();

    await button("Подготовить урок").click();
    await expect.element(page.getByText("Добавьте хотя бы один файл")).toBeVisible();

    await pick(new File(["x"], "virus.exe"));
    await expect.element(page.getByText(UNSUPPORTED_FORMAT)).toBeVisible();
    await button("Убрать virus.exe").click();
    await expect.element(page.getByText("virus.exe")).not.toBeInTheDocument();
    expect(account.calls.filter((c) => !c.startsWith("GET "))).toEqual([]);
  });

  it("puts «Назад» and «Убрать» at the edges of the heading and of the file field", async () => {
    await filesStep();
    await pick(pdf());
    await expect.element(button("Убрать a.pdf")).toBeVisible();
    const box = (part: { element: () => Element }) => part.element().getBoundingClientRect();
    expect(box(button("Назад")).left).toBe(box(heading(FILES_STEP)).left);
    const field = page.getByRole("button", { name: /^Выберите файлы/ });
    expect(box(button("Убрать a.pdf")).right).toBe(box(field).right);
  });

  it("takes files by drag", async () => {
    await filesStep();
    const dropped = new DataTransfer();
    dropped.items.add(pdf("Урок 5.pdf"));
    dropped.items.add(new File(["x"], "Запись урока.mp3", { type: "audio/mpeg" }));
    dropped.items.add(new File(["x"], "Доска.jpg", { type: "image/jpeg" }));
    page
      .getByText("или перетащите их сюда")
      .element()
      .dispatchEvent(
        new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dropped }),
      );
    await expect.element(button("Убрать Доска.jpg")).toBeVisible();
    await expect.element(button("Убрать Урок 5.pdf")).toBeVisible();
    await matchScreen("entry-files");
    await matchScreen("entry-files-phone", page.getByTestId("screen"), 360);
  });

  it("goes back to the language step with «Назад», and keeps the choice", async () => {
    const account = await filesStep();
    await button("Назад").click();
    await expect.element(button("Испанский")).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => account.onboarding?.step).toBe("lang");
  });

  it("shows the progress of each file while they are sent", async () => {
    const account = await filesStep();
    storage("holds");
    await pick(pdf());
    await button("Подготовить урок").click();
    await expect
      .element(page.getByRole("progressbar", { name: "Загрузка a.pdf" }), { timeout: 5000 })
      .toBeVisible();
    await expect.element(button("Убрать a.pdf")).not.toBeInTheDocument();
    await expect.element(button("Назад")).not.toBeInTheDocument();
    await expect.element(button("Посмотреть пример")).not.toBeInTheDocument();
    // The record names the lesson before its files are all there.
    await expect
      .poll(() => account.onboarding)
      .toEqual({ step: "first", language: "es", materialId: MATERIAL.id });
  });

  it("makes the profile once, then waits and opens the ready lesson", async () => {
    const account = await filesStep();
    storage("takes");
    await pick(pdf());
    await button("Подготовить урок").click();

    await expect.element(heading(WAIT_STEP), { timeout: 5000 }).toBeVisible();
    await expect.element(page.getByText("Страницу можно закрыть, урок сохранится")).toBeVisible();
    await expect.element(page.getByText("Статус: идёт обработка")).toBeVisible();
    await expect.element(page.getByText("a.pdf")).toBeVisible();
    await expect
      .poll(() => account.onboarding)
      .toEqual({ step: "wait", language: "es", materialId: MATERIAL.id });
    expect(calls(account, MAKE_PROFILE)).toHaveLength(1);

    account.material = { ...account.material!, status: "digestReady" };
    await expect.element(page.getByText(OPENED), { timeout: 10_000 }).toBeVisible();
    await expect.poll(() => account.onboarding?.step).toBe("finished");
  }, 20_000);

  it("uses the profile the language has already", async () => {
    const account = await filesStep({ profiles: [SPANISH] });
    storage("takes");
    await pick(pdf());
    await button("Подготовить урок").click();
    await expect.element(heading(WAIT_STEP), { timeout: 5000 }).toBeVisible();
    expect(calls(account, MAKE_PROFILE)).toHaveLength(0);
  });

  it("goes on from the step that failed with «Повторить»", async () => {
    const account = await filesStep({ refuse: { [CONFIRM]: 500 } });
    storage("takes");
    await pick(pdf());
    await button("Подготовить урок").click();
    await expect.element(page.getByText(REFUSED), { timeout: 5000 }).toBeVisible();

    await button("Повторить").click();
    await expect.element(heading(WAIT_STEP)).toBeVisible();
    expect(calls(account, MAKE_LESSON)).toHaveLength(1);
    expect(calls(account, CONFIRM)).toHaveLength(2);
  });

  it("shows the reason and «Повторить» when the lesson cannot be made", async () => {
    const account = await filesStep({ refuse: { [MAKE_LESSON]: 500 } });
    storage("takes");
    await pick(pdf());
    await button("Подготовить урок").click();
    await expect.element(page.getByText(REFUSED), { timeout: 5000 }).toBeVisible();

    await button("Повторить").click();
    await expect.element(heading(WAIT_STEP), { timeout: 5000 }).toBeVisible();
    expect(calls(account, MAKE_PROFILE)).toHaveLength(1);
  });

  it("shows «Повторить» when the profile of the language cannot be made", async () => {
    const account = await filesStep({ refuse: { [MAKE_PROFILE]: 500 } });
    storage("takes");
    await pick(pdf());
    await button("Подготовить урок").click();
    await expect.element(page.getByText(REFUSED)).toBeVisible();
    expect(calls(account, MAKE_LESSON)).toHaveLength(0);

    await button("Повторить").click();
    await expect.element(heading(WAIT_STEP), { timeout: 5000 }).toBeVisible();
  });

  it("says that the sending did not start when there is no network", async () => {
    await filesStep();
    await pick(pdf());
    await expect.element(button("Убрать a.pdf")).toBeVisible();
    vi.stubGlobal("fetch", () => Promise.reject(new Error("offline")));
    await button("Подготовить урок").click();
    await expect.element(page.getByText(REASONS.start)).toBeVisible();
    await expect.element(button("Повторить")).toBeVisible();
  });

  /** An account on the files step, with the lesson of a sending that stopped. */
  const stoppedSending: Partial<Account> = {
    onboarding: { step: "first", language: "es", materialId: MATERIAL.id },
    profiles: [SPANISH],
    material: lesson({ status: "uploading" }),
  };

  it.each<Partial<Material>>([
    { status: "uploading" },
    { status: "failed", errorReason: UPLOAD_INTERRUPTED },
  ])("deletes the unfinished lesson ($status) before it sends the files again", async (state) => {
    const account = await filesStep(stoppedSending);
    account.material = lesson(state);
    storage("takes");
    await pick(pdf());
    await button("Подготовить урок").click();
    await expect.element(heading(WAIT_STEP), { timeout: 5000 }).toBeVisible();

    const removed = account.calls.indexOf(`DELETE /materials/${MATERIAL.id}`);
    expect(removed).toBeGreaterThan(-1);
    expect(account.calls.indexOf(MAKE_LESSON)).toBeGreaterThan(removed);
  });

  it.each<{ status: Material["status"]; errorReason?: string; shows: string }>([
    { status: "digestReady", shows: OPENED },
    {
      status: "failed",
      errorReason: "Не удалось прочитать фото: текст не разобрать",
      shows: "Не удалось прочитать фото: текст не разобрать",
    },
  ])(
    "keeps a lesson the server took ($status) and sends nothing",
    async ({ status, errorReason, shows }) => {
      const account = await filesStep(stoppedSending);
      // The files did arrive, though the page did not learn it.
      account.material = lesson({ status, errorReason });
      storage("takes");
      await pick(pdf());
      await button("Подготовить урок").click();
      await expect.element(page.getByText(shows), { timeout: 10_000 }).toBeVisible();
      expect(account.calls.filter((c) => c.startsWith("DELETE "))).toEqual([]);
      expect(calls(account, MAKE_LESSON)).toHaveLength(0);
    },
    20_000,
  );
});

const EXAMPLES = [
  {
    language: "es",
    words: ["el café", "el té", "el agua", "la cuenta", "la carta"],
    heading: "Вежливая просьба",
    phrase: "Quería un café, por favor.",
    gap: "____ un té, por favor.",
    choices: ["Querías", "Quería", "Quieren"],
    right: "Quería",
    wrong: "Querías",
    sentence: "Quería un té, por favor.",
  },
  {
    language: "en",
    words: ["coffee", "tea", "water", "bill", "menu"],
    heading: "Вежливая просьба",
    phrase: "I'd like a coffee, please.",
    gap: "I'd ____ a tea, please.",
    choices: ["likes", "liking", "like"],
    right: "like",
    wrong: "likes",
    sentence: "I'd like a tea, please.",
  },
  {
    language: "sr",
    words: ["kafa", "čaj", "voda", "račun", "jelovnik"],
    heading: "В просьбе kafa меняется на kafu",
    phrase: "Jednu kafu, molim vas.",
    gap: "Jednu ____, molim vas.",
    choices: ["kafa", "kafu", "kafe"],
    right: "kafu",
    wrong: "kafa",
    sentence: "Jednu kafu, molim vas.",
  },
  {
    language: "fr",
    words: ["le café", "le thé", "l'eau", "l'addition", "la carte"],
    heading: "Вежливая просьба",
    phrase: "Je voudrais un café, s'il vous plaît.",
    gap: "Je ____ un thé, s'il vous plaît.",
    choices: ["voudrait", "voudrions", "voudrais"],
    right: "voudrais",
    wrong: "voudrait",
    sentence: "Je voudrais un thé, s'il vous plaît.",
  },
  {
    language: "de",
    words: ["der Kaffee", "der Tee", "das Wasser", "die Rechnung", "die Speisekarte"],
    heading: "Вежливая просьба",
    phrase: "Ich möchte einen Kaffee, bitte.",
    gap: "Ich ____ einen Tee, bitte.",
    choices: ["möchtest", "möchte", "möchten"],
    right: "möchte",
    wrong: "möchtest",
    sentence: "Ich möchte einen Tee, bitte.",
  },
] as const;

const text = (shown: string) => page.getByText(shown, { exact: true });
const texts = (selector: string) =>
  [...document.querySelectorAll(selector)].map((e) => e.textContent);
const pageWidth = () => document.documentElement.scrollWidth;

describe("the example", () => {
  it.each(EXAMPLES)(
    "shows the three pages in $language and fits a phone, with no request",
    async (example) => {
      const account = await filesStep({
        onboarding: { step: "first", language: example.language },
      });
      await page.viewport(360, 800);
      const before = account.calls.length;

      await button("Посмотреть пример").click();
      await expect.element(heading("Конспект")).toBeVisible();
      await expect.element(text("Пример")).toBeVisible();
      await expect.element(text("В кафе")).toBeVisible();
      expect(texts("dt")).toEqual(example.words);
      expect(texts("dd")).toEqual(["кофе", "чай", "вода", "счёт", "меню"]);
      expect(pageWidth()).toBeLessThanOrEqual(360);

      await button("Дальше").click();
      await expect.element(heading("Учебник")).toBeVisible();
      await expect.element(text("Пример")).toBeVisible();
      await expect.element(heading(example.heading)).toBeVisible();
      await expect.element(text(example.phrase)).toBeVisible();
      expect(texts("li")).toHaveLength(1);
      expect(pageWidth()).toBeLessThanOrEqual(360);

      await button("Дальше").click();
      await expect.element(heading("Тренажёр")).toBeVisible();
      await expect.element(text("Пример")).toBeVisible();
      await expect.element(text(example.gap)).toBeVisible();
      const choices = page.getByRole("group", { name: "Варианты" }).getByRole("button");
      expect(choices.elements().map((e) => e.textContent)).toEqual(example.choices);

      await button(example.wrong).click();
      await expect.element(text("Попробуйте ещё раз.")).toBeVisible();
      await expect.element(text("Верно!")).not.toBeInTheDocument();

      await button(example.right).click();
      await expect.element(text("Верно!")).toBeVisible();
      await expect.element(text(example.sentence)).toBeVisible();
      await expect.element(text("Попробуйте ещё раз.")).not.toBeInTheDocument();
      expect(pageWidth()).toBeLessThanOrEqual(360);

      expect(account.calls.slice(before)).toEqual([]);
    },
  );

  it.each([
    { way: "«Закрыть» on the first page", turns: 0, leave: "Закрыть" },
    { way: "«Закрыть» on the second page", turns: 1, leave: "Закрыть" },
    { way: "«Закрыть» on the last page", turns: 2, leave: "Закрыть" },
    { way: "«Загрузить свой урок»", turns: 2, leave: "Загрузить свой урок" },
  ])("returns to the files step, with the files kept, by $way", async ({ turns, leave }) => {
    const account = await filesStep();
    await pick(pdf());
    await expect.element(button("Убрать a.pdf")).toBeVisible();
    const before = account.calls.length;

    await button("Посмотреть пример").click();
    for (let i = 0; i < turns; i++) await button("Дальше").click();
    await button(leave).click();

    await expect.element(heading(FILES_STEP)).toBeVisible();
    await expect.element(button("Убрать a.pdf")).toBeVisible();
    expect(account.calls.slice(before)).toEqual([]);
  });

  it("has doodles on the first two pages and none on the task", async () => {
    await filesStep();
    const doodles = () => document.querySelectorAll('[data-slot="doodles"] [data-place]');
    await button("Посмотреть пример").click();
    for (const title of ["Конспект", "Учебник"]) {
      await expect.element(heading(title)).toBeVisible();
      await expect.poll(() => doodles().length).toBeGreaterThan(0);
      expect(doodles().length).toBeLessThanOrEqual(2);
      await button("Дальше").click();
    }
    await expect.element(heading("Тренажёр")).toBeVisible();
    expect(document.querySelector('[data-slot="doodles"]')).toBeNull();
  });

  it("draws the three pages", async () => {
    await filesStep();
    const draw = async (name: string) => {
      await matchScreen(name);
      await matchScreen(`${name}-phone`, page.getByTestId("screen"), 360);
    };
    await button("Посмотреть пример").click();
    await draw("entry-example-words");
    await button("Дальше").click();
    await draw("entry-example-rule");
    await button("Дальше").click();
    // The marks of both answers: the wrong one, then the right one.
    await button("Querías").click();
    await draw("entry-example-wrong");
    await button("Quería").click();
    await draw("entry-example-right");
  }, 20_000);
});

describe("a person who comes back", () => {
  it("sees the wait step when the files were all sent", async () => {
    serve(sent());
    open();
    await expect.element(heading(WAIT_STEP)).toBeVisible();
    await expect.element(page.getByText("lesson-12.pdf")).toBeVisible();
    await matchScreen("entry-wait");
    await matchScreen("entry-wait-phone", page.getByTestId("screen"), 360);
  });

  it.each([
    { way: "the files are on their way", start: sent({ status: "uploading" }) },
    {
      way: "the sending stopped",
      start: sent({ status: "failed", errorReason: UPLOAD_INTERRUPTED }),
    },
    { way: "the lesson is gone", start: { ...sent(), material: null } },
  ])("sees the files step when $way", async ({ start }) => {
    serve(start);
    open();
    await expect.element(heading(FILES_STEP)).toBeVisible();
  });

  it.each(["digestReady", "failed", "noLanguage"] as const)(
    "sees the lesson page when the lesson is %s",
    async (status) => {
      const account = serve(sent({ status }));
      open();
      await expect.element(page.getByText(OPENED)).toBeVisible();
      await expect.poll(() => account.onboarding?.step).toBe("finished");
    },
  );

  it("can read the lesson again when the server did not answer", async () => {
    serve({ ...sent(), refuse: { [`GET /materials/${MATERIAL.id}`]: 500 } });
    open();
    await expect
      .element(page.getByText("Не удалось узнать, как идёт урок: нет связи с сервером."))
      .toBeVisible();
    await button("Повторить").click();
    await expect.element(page.getByText("lesson-12.pdf")).toBeVisible();
  });
});

describe("a lesson that stops while the person waits", () => {
  it.each([
    {
      status: "failed" as const,
      errorReason: "Не удалось прочитать фото: текст не разобрать",
      shows: "Не удалось прочитать фото: текст не разобрать",
      action: "Повторить",
      path: "retry",
    },
    {
      status: "noLanguage" as const,
      errorReason: undefined,
      shows:
        "Не нашли здесь ничего по испанскому. Конспекта нет, в «Словарь» и «Учебник» ничего не добавили.",
      action: "Всё равно разобрать",
      path: "analyze-anyway",
    },
  ])(
    "shows why and «$action» for $status",
    async ({ status, errorReason, shows, action, path }) => {
      const account = serve(sent());
      open();
      await expect.element(page.getByText("Статус: идёт обработка")).toBeVisible();

      account.material = lesson({ status, errorReason });
      await expect.element(page.getByText(shows), { timeout: 10_000 }).toBeVisible();
      await button(action).click();
      await expect.element(page.getByText("Статус: идёт обработка")).toBeVisible();
      expect(calls(account, `POST /materials/${MATERIAL.id}/${path}`)).toHaveLength(1);
    },
    20_000,
  );
});
