import { getProfilesGetTextbookQueryKey } from "@airepetitor/contract/react-query";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Outlet, Route, Routes, matchRoutes } from "react-router";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { Pen } from "@/components/kit/pen.tsx";
import type * as SerbianScript from "@/shared/serbian/script.tsx";
import { textbookRoutes } from "./routes.tsx";
import { TextbookScreen } from "./TextbookScreen.tsx";

// The choice of Serbian script lives in the browser, so a static page has none to read.
const chosen = vi.hoisted(() => ({ script: "latin" }));
vi.mock("@/shared/serbian/script.tsx", async (original) => ({
  ...(await original<typeof SerbianScript>()),
  useSerbianScript: () => [chosen.script, () => undefined],
}));

const PROFILE = { id: "p1", language: "en", name: "Английский", createdAt: "2026-03-01T08:00:00Z" };

const entry = (id: string, title: string, seeAlso: { id: string; title: string }[] = []) => ({
  id,
  title,
  rule: [`Правило «${title}».`],
  examples: [],
  seeAlso,
  angles: [],
});

const TEXTBOOK = {
  sections: [
    {
      key: "grammar",
      title: "Грамматика",
      topics: [
        {
          id: "t1",
          title: "Прошедшее время",
          entries: [entry("e1", "Past Simple", [{ id: "e2", title: "Артикль the" }])],
        },
        { id: "t2", title: "Артикли", entries: [entry("e2", "Артикль the")] },
      ],
    },
    {
      key: "functions",
      title: "Речевые функции",
      topics: [
        {
          id: "t3",
          title: "Путешествия",
          entries: [
            {
              ...entry("e3", "В дороге"),
              examples: [{ target: "Where is my luggage?", translation: "Где мой багаж?" }],
            },
          ],
        },
      ],
    },
  ],
};

/** The page as it reads: each word that the Learner can tap as its letters only. */
const asText = (out: string) => out.replace(/<span data-slot="word"[^>]*>(.*?)<\/span>/g, "$1");

const draw = (
  at: string,
  {
    textbook = TEXTBOOK as object,
    language = "en",
    profileId = "p1",
    readOnly = false,
    /** The answer to the read of the textbook; `null` while it has none. */
    answer = { status: 200, data: textbook } as object | null,
    screen = <TextbookScreen />,
    /** Keeps the mark of each word that can be tapped. */
    words = false,
  } = {},
) => {
  const client = new QueryClient();
  if (answer) client.setQueryData(getProfilesGetTextbookQueryKey(profileId), answer);
  const profile = { ...PROFILE, id: profileId, language, readOnly };
  const context = { profile, materials: [] };
  const out = renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[at]}>
        <Routes>
          <Route path="/profiles/:profileId" element={<Outlet context={context} />}>
            <Route path="textbook" element={screen} />
            <Route path="textbook/:topicId" element={screen} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return words ? out : asText(out);
};

/** The page itself, without the loading states around it. */
const sheets = (out: string) => out.slice(out.indexOf("<article"));

/** The Topics of the notebook, each from its start to the start of the next, with its classes. */
const topics = (out: string) =>
  [...out.matchAll(/<section id="topic-([^"]*)" class="([^"]*)">/g)].map((found, i, all) => ({
    id: found[1]!,
    classes: found[2]!.split(" "),
    text: out.slice(found.index, all[i + 1]?.index),
  }));

/** The classes of each heading of a level. */
const headings = (out: string, level: number) =>
  [...out.matchAll(new RegExp(`<h${level} [^>]*class="([^"]*)"`, "g"))].map(([, classes]) =>
    classes!.split(" "),
  );

describe("textbookRoutes", () => {
  it("has a page for the whole textbook and a page for one Topic", () => {
    expect(matchRoutes(textbookRoutes, "/textbook")?.at(-1)?.route.path).toBe("textbook");
    expect(matchRoutes(textbookRoutes, "/textbook/t1")?.at(-1)?.params).toEqual({ topicId: "t1" });
  });
});

describe("TextbookScreen", () => {
  it("shows every Section and Topic of «Учебник» in one notebook", () => {
    const out = draw("/profiles/p1/textbook");
    expect(out).toContain('data-slot="spread"');
    expect(sheets(out)).toMatch(/<h1[^>]*>Учебник<\/h1>/);
    for (const title of ["Грамматика", "Речевые функции"])
      expect(sheets(out)).toMatch(new RegExp(`<h2[^>]*>${title}</h2>`));
    for (const title of ["Прошедшее время", "Артикли", "Путешествия"])
      expect(sheets(out)).toMatch(new RegExp(`<h3[^>]*>${title}</h3>`));
    expect(topics(out).map((t) => t.id)).toEqual(["t1", "t2", "t3"]);
    expect(out).not.toContain("1 правило");
    // «см. также» stays on the page.
    expect(out).toContain('href="/profiles/p1/textbook#study-e2"');
  });

  it("puts the name of a Topic on the marker band, with a thin line between its rules only", () => {
    const textbook = {
      sections: [
        {
          key: "grammar",
          title: "Грамматика",
          topics: [
            {
              id: "t1",
              title: "Прошедшее время",
              entries: [entry("e1", "Past Simple"), entry("e2", "Past Continuous")],
            },
          ],
        },
      ],
    };
    const out = draw("/profiles/p1/textbook", { textbook });
    expect(out).toMatch(/<div data-slot="spread-title"[^>]*><h3[^>]*>Прошедшее время<\/h3><\/div>/);
    const [first, second] = out.split('id="study-').slice(1);
    expect(first).not.toContain("spread-lines");
    expect(second).toContain("spread-lines");
    expect(out).not.toContain("2 правила");
  });

  it("keeps the topic list on top, closed, with the name of the first Topic at the start", () => {
    const out = draw("/profiles/p1/textbook");
    const bar = out.slice(out.indexOf('data-slot="spread-bar"'), out.indexOf("<section"));
    expect(bar).toContain("sticky top-cover");
    expect(bar).toMatch(/<button[^>]*aria-expanded="false"/);
    expect(bar).toContain("Тема: </span>Прошедшее время");
  });

  it("keeps the headings of the Sections for a screen reader and paper only", () => {
    const found = headings(draw("/profiles/p1/textbook"), 2);
    expect(found).toHaveLength(2);
    for (const classes of found)
      expect(classes).toEqual(expect.arrayContaining(["sr-only", "print:not-sr-only"]));
  });

  it("names no Section over a Topic of the whole notebook", () => {
    expect(draw("/profiles/p1/textbook")).not.toContain("Учебник · ");
  });

  it("opens the whole notebook at the link of a Topic, and prints that Topic only", () => {
    const out = draw("/profiles/p1/textbook/t2");
    expect(topics(out).map((t) => [t.id, t.classes.includes("print:hidden")])).toEqual([
      ["t1", true],
      ["t2", false],
      ["t3", true],
    ]);
    // Paper names the Section of the Topic, and no other heading of the page.
    expect(out.match(/Учебник · /g)).toHaveLength(1);
    expect(topics(out)[1]!.text).toMatch(
      /<div data-slot="spread-full" class="[^"]*hidden[^"]*print:block"><p [^>]*>Учебник · Грамматика</,
    );
    for (const classes of headings(out, 2)) expect(classes).toContain("print:hidden");
    expect(out).toMatch(/<div data-slot="spread-row" class="[^"]*print:hidden[^"]*">.{0,400}<h1/);
  });

  it("leads «см. также» at the link of a Topic to the address of the Topic of the rule", () => {
    const out = draw("/profiles/p1/textbook/t1");
    expect(out).toContain('href="/profiles/p1/textbook/t2#study-e2"');
  });

  it("draws «См. также» in the link colour of the design", () => {
    const out = draw("/profiles/p1/textbook");
    expect(out).toMatch(/<a class="text-primary" href="[^"]*"[^>]*>Артикль the<\/a>/);
  });

  it("lets the Learner tap each word of the studied language, and no Russian word", () => {
    const out = draw("/profiles/p1/textbook/t3", { words: true });
    const tapped = [...out.matchAll(/<span data-slot="word" role="button"[^>]*>([^<]*)</g)].map(
      ([, word]) => word,
    );
    expect(tapped).toEqual(expect.arrayContaining(["Where", "is", "my", "luggage"]));
    expect(tapped.join("")).not.toMatch(/\p{Script=Cyrillic}/u);
    expect(sheets(asText(out))).toContain("Where is my luggage?");
  });

  it("says that there is no such Topic, over the whole notebook", () => {
    const out = draw("/profiles/p1/textbook/gone");
    expect(out).toContain("Такой темы в учебнике нет. Выберите тему в списке.");
    expect(topics(out).map((t) => t.id)).toEqual(["t1", "t2", "t3"]);
    for (const topic of topics(out)) expect(topic.classes).not.toContain("print:hidden");
  });

  it("has no «Здесь ошибка» in a read-only notebook", () => {
    expect(draw("/profiles/p1/textbook")).toContain(">Здесь ошибка<");
    expect(draw("/profiles/p1/textbook", { readOnly: true })).not.toContain("Здесь ошибка");
  });

  it("has no «Здесь ошибка» on a rule of closed class lessons only", () => {
    const entries = [{ ...entry("e1", "Past Simple"), closed: true }, entry("e2", "Past Perfect")];
    const topics = [{ id: "t1", title: "Прошедшее время", entries }];
    const textbook = { sections: [{ key: "grammar", title: "Грамматика", topics }] };
    const out = draw("/profiles/p1/textbook", { textbook });
    const [closed, open] = out.split('id="study-').slice(1);
    expect(closed).not.toContain("Здесь ошибка");
    expect(open).toContain(">Здесь ошибка<");
  });

  it.each(["/profiles/p1/textbook", "/profiles/p1/textbook/t1"])(
    "shows an empty textbook with no topic list at %s",
    (at) => {
      const out = draw(at, { textbook: { sections: [] } });
      expect(out).toContain("Здесь появится всё, что вы прошли");
      expect(out).not.toContain('data-slot="spread-bar"');
      expect(out).not.toContain("Такой темы");
    },
  );

  it.each([
    ["the whole textbook", "/profiles/p1/textbook", TEXTBOOK],
    ["the link of a Topic", "/profiles/p1/textbook/t1", TEXTBOOK],
    ["an empty textbook", "/profiles/p1/textbook", { sections: [] }],
  ])("has the Serbian script switch at the top of %s", (_, at, textbook) => {
    const out = draw(at, { textbook, language: "sr" });
    expect(out.match(/Ћирилица/g)).toHaveLength(1);
    expect(out.indexOf("Ћирилица")).toBeLessThan(out.search(/data-slot="spread-(full|bar)"/));
  });
});

describe("a new sheet of «Учебник»", () => {
  const sheet = {
    ...entry("e1", "Наречия времени"),
    rule: ["Объяснение правила."],
    view: {
      kind: "scale" as const,
      scale: [
        { form: "ayer", caption: "вчера" },
        { form: "hoy", caption: "сегодня" },
      ],
    },
    table: { columns: ["Слово"], rows: [[{ segments: [{ text: "mañana", changed: false }] }]] },
    examples: [{ target: "Llegó anoche.", translation: "Он пришёл вчера вечером." }],
    exceptions: ["todavía — ещё"],
    angles: [{ heading: "Через календарь", text: "Объяснение урока." }],
  };
  const drawSheet = (of: object, language = "en") =>
    sheets(
      draw("/profiles/p1/textbook/t1", {
        language,
        textbook: {
          sections: [
            {
              key: "grammar",
              title: "Грамматика",
              topics: [{ id: "t1", title: "Время", entries: [of] }],
            },
          ],
        },
      }),
    );

  it("shows its scheme, table, examples and exceptions in this order", () => {
    const out = drawSheet(sheet);
    const places = ["ayer", "mañana", "Llegó", "Исключения", "todavía"].map((x) => out.indexOf(x));
    expect(places).not.toContain(-1);
    expect(places).toEqual([...places].sort((a, b) => a - b));
  });

  it("keeps its explanations behind the closed «Почему?»", () => {
    const out = drawSheet(sheet);
    expect(out).toMatch(/<button[^>]*aria-expanded="false"[^>]*>Почему\?<\/button>/);
    for (const hidden of ["Объяснение правила.", "Через календарь", "Объяснение урока."])
      expect(out).not.toContain(hidden);
  });

  it("has no part for exceptions that the rule does not have", () => {
    const { exceptions: _, ...bare } = sheet;
    expect(drawSheet(bare)).not.toContain("Исключения");
  });

  it("leaves an old sheet with its text in sight and no «Почему?»", () => {
    const { view: _, exceptions: __, ...old } = sheet;
    const out = drawSheet(old);
    for (const shown of ["Объяснение правила.", "Объяснение урока."]) expect(out).toContain(shown);
    expect(out).not.toContain("Почему?");
  });

  it("has «Здесь ошибка» under «Почему?», and under an old sheet", () => {
    const { view: _, exceptions: __, ...old } = sheet;
    const out = drawSheet(sheet);
    expect(out.match(/>Здесь ошибка</g)).toHaveLength(1);
    expect(out.indexOf(">Здесь ошибка<")).toBeGreaterThan(out.indexOf(">Почему?<"));
    expect(drawSheet(old)).toContain(">Здесь ошибка<");
  });

  it("offers «Вернуть, как было» at a rule that was fixed", () => {
    expect(drawSheet(sheet)).not.toContain("Вернуть, как было");
    expect(drawSheet({ ...sheet, checkId: "c1" })).toContain(">Вернуть, как было<");
  });

  const fork = (...forms: [string, string, string][]) => ({
    ...entry("e1", "Hay или está"),
    view: {
      kind: "fork" as const,
      fork: {
        question: "Предмет уже известен?",
        branches: forms.map(([form, label, example]) => ({ form, label, example })),
      },
    },
    examples: [
      ...forms.map(([, , target]) => ({ target, translation: `Перевод: ${target}` })),
      { target: "Aquí hay un parque.", translation: "Здесь есть парк." },
    ],
  });
  const HAY: [string, string, string] = ["hay", "Предмет новый.", "Hay un árbol."];
  const ESTA: [string, string, string] = ["está", "Предмет известен.", "El árbol está aquí."];

  it("puts the two forms that it compares on the two sheets, each with its example", () => {
    const out = drawSheet(fork(HAY, ESTA));
    const forms = out.split('data-slot="contrast-form"').slice(1);
    expect(forms).toHaveLength(2);
    for (const [i, [form, label, example]] of [HAY, ESTA].entries()) {
      const places = [form, label, `Перевод: ${example}`].map((x) => forms[i]!.indexOf(x));
      expect(places).not.toContain(-1);
      expect(places).toEqual([...places].sort((a, b) => a - b));
    }
    expect(out).not.toContain('data-slot="fork"');
    expect(out.indexOf("Предмет уже известен?")).toBeLessThan(out.indexOf("contrast-form"));
    // An example that no branch shows is listed once, and that of a branch is not listed again.
    expect(out.match(/Здесь есть парк\./g)).toHaveLength(1);
    expect(out.match(/Перевод: Hay un árbol\./g)).toHaveLength(1);
  });

  it("keeps a choice between three forms on one sheet", () => {
    const out = drawSheet(fork(HAY, ESTA, ["es", "Что это.", "Es un árbol."]));
    expect(out).toContain('data-slot="fork"');
    expect(out).not.toContain("contrast-form");
  });

  const PICTURE = [
    { place: "on", form: "na", caption: "на" },
    { place: "below", form: "ispod", caption: "под" },
  ];
  const places = {
    ...entry("e1", "Где стоит предмет"),
    view: { kind: "picture" as const, picture: PICTURE },
  };

  it("shows the forms of a picture with their captions, and no drawing", () => {
    const out = drawSheet(places);
    expect(out).not.toContain('data-slot="picture"');
    const words = out.split('data-slot="picture-word"').slice(1);
    expect(words).toHaveLength(2);
    for (const [i, { form, caption }] of PICTURE.entries()) {
      expect(words[i]).toContain(`>${form}</span>`);
      expect(words[i]).toContain(`>${caption}</span>`);
    }
  });

  it("writes the forms of a picture in the chosen Serbian script", () => {
    chosen.script = "cyrillic";
    onTestFinished(() => {
      chosen.script = "latin";
    });
    const out = drawSheet(places, "sr");
    expect(out).toContain(">на</span>");
    expect(out).toContain(">испод</span>");
    expect(out).not.toContain("ispod");
  });
});

/** The key of the pen of the screen: its drawing lasts as long as the key stays. */
const penKey = (at: string, profileId = "p1") => {
  let key: string | null = null;
  function Probe() {
    const pen = TextbookScreen().props.children as ReactElement;
    if (pen.type === Pen) key = pen.key;
    return null;
  }
  draw(at, { profileId, screen: <Probe /> });
  return key;
};

describe("the pen of «Учебник»", () => {
  const PEN = 'aria-label="Взять ручку"';

  it("lies on the notebook, also on one with no Topics", () => {
    expect(draw("/profiles/p1/textbook")).toContain(PEN);
    expect(draw("/profiles/p1/textbook/t2")).toContain(PEN);
    expect(draw("/profiles/p1/textbook", { textbook: { sections: [] } })).toContain(PEN);
  });

  it("is not there while the screen loads, or when the notebook did not open", () => {
    expect(draw("/profiles/p1/textbook", { answer: null })).not.toContain(PEN);
    const failed = { status: 404, data: { message: "нет" } };
    expect(draw("/profiles/p1/textbook", { answer: failed })).not.toContain(PEN);
  });

  it("keeps the drawing over a link to a Topic, and drops it for another Profile", () => {
    expect(penKey("/profiles/p1/textbook")).toBe("p1");
    expect(penKey("/profiles/p1/textbook/t2")).toBe("p1");
    expect(penKey("/profiles/p2/textbook", "p2")).toBe("p2");
  });
});
