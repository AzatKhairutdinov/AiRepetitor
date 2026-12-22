import {
  getProfilesGetDictionaryQueryKey,
  getProfilesGetTextbookQueryKey,
} from "@airepetitor/contract/react-query";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Outlet, Route, Routes, matchRoutes } from "react-router";
import { describe, expect, it, vi } from "vitest";
import type * as SerbianScript from "@/shared/serbian/script.tsx";
import { textbookRoutes } from "./routes.tsx";
import { TextbookScreen } from "./TextbookScreen.tsx";

// The choice of Serbian script lives in the browser, so a static page has none to read.
vi.mock("@/shared/serbian/script.tsx", async (original) => ({
  ...(await original<typeof SerbianScript>()),
  useSerbianScript: () => ["latin", () => undefined],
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

const DICTIONARY = {
  topics: [
    { id: "dt1", title: "Дорога", words: [{ id: "w1", word: "luggage", translation: "багаж" }] },
  ],
};

const draw = (at: string, dictionary?: typeof DICTIONARY) => {
  const client = new QueryClient();
  client.setQueryData(getProfilesGetTextbookQueryKey("p1"), { status: 200, data: TEXTBOOK });
  if (dictionary)
    client.setQueryData(getProfilesGetDictionaryQueryKey("p1"), { status: 200, data: dictionary });
  const context = { profile: PROFILE, materials: [] };
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[at]}>
        <Routes>
          <Route path="/profiles/:profileId" element={<Outlet context={context} />}>
            <Route path="textbook" element={<TextbookScreen />} />
            <Route path="textbook/:topicId" element={<TextbookScreen />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

/** The text of the page without the list of Topics beside it. */
const sheets = (out: string) => out.slice(out.indexOf("<article"));

describe("textbookRoutes", () => {
  it("has a page for the whole textbook and a page for one Topic", () => {
    expect(matchRoutes(textbookRoutes, "/textbook")?.at(-1)?.route.path).toBe("textbook");
    expect(matchRoutes(textbookRoutes, "/textbook/t1")?.at(-1)?.params).toEqual({ topicId: "t1" });
  });
});

describe("TextbookScreen", () => {
  it("shows «Учебник» with every Section and Topic beside «Темы учебника»", () => {
    const out = draw("/profiles/p1/textbook");
    expect(out).toContain('aria-label="Темы учебника"');
    expect(out).toContain('href="/profiles/p1/textbook/t2"');
    expect(sheets(out)).toMatch(/<h1[^>]*>Учебник<\/h1>/);
    for (const title of ["Грамматика", "Речевые функции"])
      expect(sheets(out)).toMatch(new RegExp(`<h2[^>]*>${title}</h2>`));
    for (const title of ["Прошедшее время", "Артикли", "Путешествия"])
      expect(sheets(out)).toMatch(new RegExp(`<h3[^>]*>${title}</h3>`));
    expect(out).not.toContain("← Весь учебник");
    // «см. также» stays on the page.
    expect(out).toContain('href="/profiles/p1/textbook#study-e2"');
  });

  it("shows one Topic with «← Весь учебник» on its page", () => {
    const out = draw("/profiles/p1/textbook/t1");
    expect(out).toMatch(/<a[^>]*href="\/profiles\/p1\/textbook"[^>]*>← Весь учебник<\/a>/);
    expect(sheets(out)).toMatch(/<h1[^>]*>Прошедшее время<\/h1>/);
    expect(sheets(out)).toContain("1 правило");
    expect(sheets(out)).not.toContain("В дороге");
    expect(sheets(out)).not.toContain("Правило «Артикль the».");
    // «см. также» to another Topic leads to its page, at the rule.
    expect(out).toContain('href="/profiles/p1/textbook/t2#study-e2"');
  });

  it("draws «← Весь учебник» and «См. также» in the link colour of the design", () => {
    const out = sheets(draw("/profiles/p1/textbook/t1"));
    const links = [...out.matchAll(/<a ([^>]*)>(← Весь учебник|Артикль the)<\/a>/g)];
    expect(links.map((m) => m[2])).toEqual(["← Весь учебник", "Артикль the"]);
    for (const [, attributes] of links) expect(attributes).toContain('class="text-primary"');
  });

  it("gives a hint from «Словарь» on a word in the text", () => {
    const out = draw("/profiles/p1/textbook/t3", DICTIONARY);
    expect(out).toContain("<b>luggage</b> — багаж");
  });

  it("opens without hints while «Словарь» is not there", () => {
    const out = draw("/profiles/p1/textbook/t3");
    expect(sheets(out)).toContain("Where is my luggage?");
    expect(out).not.toContain('role="tooltip"');
  });

  it("says that there is no such Topic, with «← Весь учебник»", () => {
    const out = draw("/profiles/p1/textbook/gone");
    expect(out).toContain("Такой темы в учебнике нет.");
    expect(out).toContain("← Весь учебник");
  });
});
