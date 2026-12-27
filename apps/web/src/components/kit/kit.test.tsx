import { type ReactElement, type ReactNode, isValidElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type * as ReactRouter from "react-router";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { PRODUCT_NAME } from "@/lib/product.ts";
import { Button } from "../ui/button.tsx";
import { AppShell } from "./app-shell.tsx";
import { Banner } from "./banner.tsx";
import { CentredPage } from "./centred-page.tsx";
import { Combobox, comboboxKey } from "./combobox.tsx";
import { DataTable } from "./data-table.tsx";
import { DetailPage } from "./detail-page.tsx";
import { EmptyState } from "./empty-state.tsx";
import { Fork } from "./fork.tsx";
import { Formula } from "./formula.tsx";
import { Glass, glassClass } from "./glass.tsx";
import { ListPage } from "./list-page.tsx";
import { Loading } from "./loading.tsx";
import { Logo } from "./logo.tsx";
import { PageHeader } from "./page-header.tsx";
import { Picture } from "./picture.tsx";
import { RuleCheck, RuleCheckOutcome } from "./rule-check.tsx";
import { Scale } from "./scale.tsx";
import {
  NavigationMenuContent,
  NavigationMenuLink,
  NavigationMenuTrigger,
} from "../ui/navigation-menu.tsx";
import { Section } from "./section.tsx";
import { StatusBadge } from "./status-badge.tsx";
import { Toast } from "./toast.tsx";
import { AccountList, LessonList, TopMenu } from "./top-menu.tsx";

const html = renderToStaticMarkup;

// A static page cannot move to another address, so the tests read what the menu asks for.
const navigate = vi.hoisted(() => vi.fn());
vi.mock("react-router", async (original) => ({
  ...(await original<typeof ReactRouter>()),
  useNavigate: () => navigate,
}));

describe("Loading", () => {
  it("shows the text «Загрузка…»", () => {
    expect(html(<Loading />)).toContain(">Загрузка…<");
  });
});

describe("PageHeader", () => {
  it("shows the title as the page heading, then the description and the actions", () => {
    const out = html(
      <PageHeader title="Материалы" description="Все ваши" actions={<b>Новый</b>} />,
    );
    expect(out).toContain("<h1");
    expect(out).toContain("Материалы");
    expect(out).toContain("Все ваши");
    expect(out).toContain("<b>Новый</b>");
  });

  it("leaves out the description and the actions when it has none", () => {
    expect(html(<PageHeader title="Материалы" />)).not.toContain("<p");
  });

  it("has a larger title and description for a screen that asks a question", () => {
    const usual = html(<PageHeader title="Сколько?" description="Выберите" />);
    const large = html(<PageHeader size="large" title="Сколько?" description="Выберите" />);
    expect(usual).not.toContain("text-xl");
    expect(large).toContain("md:text-5xl");
    expect(large).toContain("text-xl");
  });
});

describe("Section", () => {
  it("shows a second-level heading above its content", () => {
    const out = html(<Section title="Источники">тело</Section>);
    expect(out).toMatch(/<h2[^>]*>Источники<\/h2>/);
    expect(out).toContain("тело");
  });
});

describe("EmptyState", () => {
  it("shows the title, the description and the action", () => {
    const out = html(<EmptyState title="Пусто" description="Добавьте" action={<i>Добавить</i>} />);
    expect(out).toContain("Пусто");
    expect(out).toContain("Добавьте");
    expect(out).toContain("<i>Добавить</i>");
  });
});

describe("Banner", () => {
  it("shows the title and the text", () => {
    const out = html(<Banner title="Внимание">Текст</Banner>);
    expect(out).toContain('role="alert"');
    expect(out).toContain("Внимание");
    expect(out).toContain("Текст");
  });

  it("looks different for an error", () => {
    expect(html(<Banner tone="error">Текст</Banner>)).not.toBe(html(<Banner>Текст</Banner>));
  });
});

describe("Toast", () => {
  it("says the message as a status, with its action", () => {
    const out = html(<Toast message="Слово перенесено" action="Отменить" />);
    expect(out).toContain('role="status"');
    expect(out).toContain(">Слово перенесено</span>");
    expect(out).toContain(">Отменить</button>");
  });

  it("keeps only the place of the status while it has no message", () => {
    const out = html(<Toast action="Отменить" />);
    expect(out).toContain('role="status"');
    expect(out).not.toContain("<button");
  });
});

describe("StatusBadge", () => {
  it("marks the tone it shows", () => {
    expect(html(<StatusBadge tone="failed">Ошибка</StatusBadge>)).toContain('data-status="failed"');
  });

  it("gives each tone its own look", () => {
    const tones = ["waiting", "progress", "done", "failed"] as const;
    const looks = tones.map((tone) => html(<StatusBadge tone={tone}>x</StatusBadge>));
    expect(new Set(looks).size).toBe(tones.length);
  });
});

describe("DataTable", () => {
  const columns = [
    { key: "name", header: "Имя", cell: (row: { id: string; name: string }) => row.name },
  ];

  it("shows a header and a row for each item", () => {
    const rows = [
      { id: "1", name: "Один" },
      { id: "2", name: "Два" },
    ];
    const out = html(<DataTable columns={columns} rows={rows} rowKey={(r) => r.id} empty="Нет" />);
    expect(out).toContain("<th");
    expect(out).toContain("Имя");
    expect(out).toContain("Один");
    expect(out).toContain("Два");
    expect(out).not.toContain("Нет");
  });

  it("shows the empty state when there are no rows", () => {
    const out = html(<DataTable columns={columns} rows={[]} rowKey={(r) => r.id} empty="Нет" />);
    expect(out).toContain("Нет");
    expect(out).not.toContain("<table");
  });

  it("lines a column up to the right when it asks to", () => {
    const rows = [{ id: "1", name: "Один" }];
    const right = [{ ...columns[0]!, align: "right" as const }];
    const aligned = html(
      <DataTable columns={right} rows={rows} rowKey={(r) => r.id} empty="Нет" />,
    );
    const plain = html(
      <DataTable columns={columns} rows={rows} rowKey={(r) => r.id} empty="Нет" />,
    );
    expect(aligned.match(/text-right/g)).toHaveLength(2);
    expect(plain).not.toContain("text-right");
  });
});

describe("ListPage", () => {
  it("shows the header, the toolbar and the list", () => {
    const out = html(
      <ListPage title="Материалы" toolbar={<u>Поиск</u>}>
        список
      </ListPage>,
    );
    expect(out).toContain("<main");
    expect(out).toContain("Материалы");
    expect(out).toContain("<u>Поиск</u>");
    expect(out).toContain("список");
  });
});

describe("DetailPage", () => {
  it("shows the header, the status, the sections and the side column", () => {
    const out = html(
      <DetailPage title="Материал" status={<u>Готов</u>} aside={<s>Рядом</s>}>
        тело
      </DetailPage>,
    );
    expect(out).toContain("<main");
    expect(out).toContain("Материал");
    expect(out).toContain("<u>Готов</u>");
    expect(out).toContain("тело");
    expect(out).toContain("<aside");
    expect(out).toContain("<s>Рядом</s>");
  });

  it("has no side column when it has none", () => {
    expect(html(<DetailPage title="Материал">тело</DetailPage>)).not.toContain("<aside");
  });
});

describe("Logo", () => {
  it("shows the sign of each theme, silent for a screen reader, then the product name", () => {
    const out = html(<Logo />);
    // Vite gives a small file as a data address, so the source holds the picture, not the file name.
    const signs = [...out.matchAll(/<img src="([^"]*svg[^"]*)" alt="" class="([^"]*)"/g)];
    expect(signs.map((sign) => sign[2])).toEqual([
      "size-8 shrink-0 dark:hidden",
      "hidden size-8 shrink-0 dark:block",
    ]);
    expect(signs[0]?.[1]).not.toBe(signs[1]?.[1]);
    expect(out.lastIndexOf("<img")).toBeLessThan(out.indexOf(PRODUCT_NAME));
  });
});

describe("Glass", () => {
  it("draws a see-through surface with a blur and round corners around its content", () => {
    const out = html(<Glass>тело</Glass>);
    for (const name of ["bg-glass", "border-glass-line", "shadow-glass", "backdrop-blur-glass"]) {
      expect(out, name).toContain(name);
    }
    expect(out).toContain("rounded-panel");
    expect(out).toContain("тело");
  });

  it("gives its grey text the main text colour", () => {
    expect(glassClass.split(" ")).toContain("glass-text");
  });
});

describe("CentredPage", () => {
  it("shows the logo and the product line above a card with the title and the content", () => {
    const out = html(<CentredPage title="Вход">форма</CentredPage>);
    expect(out).toContain("<main");
    expect(out).toContain('data-slot="logo"');
    expect(out).toContain(PRODUCT_NAME);
    expect(out).toContain("Загружайте свои материалы по языку");
    expect(out).toMatch(/<h1[^>]*>Вход<\/h1>/);
    expect(out).toContain("форма");
    expect(out.indexOf(PRODUCT_NAME)).toBeLessThan(out.indexOf('data-slot="card"'));
  });

  it("shows a loading or an error answer in the card with no title", () => {
    const out = html(
      <CentredPage>
        <Loading />
      </CentredPage>,
    );
    expect(out).not.toContain("<h1");
    expect(out).toContain(">Загрузка…<");
  });

  it("shows no second logo and fills no whole screen under the top menu", () => {
    const out = html(<CentredPage underMenu>языки</CentredPage>);
    expect(out).not.toContain('data-slot="logo"');
    expect(out).not.toContain("min-h-svh");
    expect(out).toContain("Загружайте свои материалы по языку");
  });
});

describe("AppShell", () => {
  const out = html(<AppShell menu={<nav>меню</nav>}>экран</AppShell>);
  const header = out.slice(0, out.indexOf("</header>"));

  it("shows the menu in a header above the content", () => {
    expect(header).toContain("<nav>меню</nav>");
    expect(out.indexOf("</header>")).toBeLessThan(out.indexOf("экран"));
  });

  it("keeps the header at the top while the page scrolls, and leaves it off paper", () => {
    const tag = header.match(/<header[^>]*>/)![0];
    expect(tag).toContain("sticky top-0");
    expect(tag).toContain("print:hidden");
  });

  it("lays glass behind the menu, so that a list of the menu can blur the page too", () => {
    // The glass closes before the row opens: nothing of the header sits inside the blurred box.
    expect(header).toMatch(/<div data-slot="glass" class="[^"]*absolute[^"]*"[^>]*><\/div><div/);
  });

  it("gives the menu and the content one maximum width", () => {
    expect(out.match(/max-w-360/g)).toHaveLength(2);
  });
});

// The parts of the menu hold no state, so a test can call one and read the elements it returns.
const elements = (node: ReactNode, found: ReactElement<Record<string, unknown>>[] = []) => {
  if (Array.isArray(node)) node.forEach((child) => elements(child, found));
  else if (isValidElement<Record<string, unknown>>(node)) {
    found.push(node);
    elements(node.props.children as ReactNode, found);
  }
  return found;
};

const PROFILES = [
  { id: "p1", language: "en" as const, name: "Английский", createdAt: "2026-03-01T08:00:00Z" },
  { id: "p2", language: "es" as const, name: "Испанский", createdAt: "2026-03-02T08:00:00Z" },
];

const lesson = (id: string, title: string) => ({
  id,
  profileId: "p1",
  title,
  status: "digestReady" as const,
  createdAt: "2026-03-14T09:30:00Z",
});
const LESSONS = [
  { ...lesson("m3", "Артикли"), status: "processing" as const },
  { ...lesson("m2", "Past Simple"), blockCount: 3 },
  { ...lesson("m1", "Времена"), status: "failed" as const },
];

const topic = (id: string, title: string, rules: number) => ({
  id,
  title,
  entries: Array.from({ length: rules }, (_, i) => ({
    id: `${id}-${i}`,
    title: "Правило",
    rule: [],
    examples: [],
    seeAlso: [],
    angles: [],
  })),
});
const SECTIONS = [
  {
    key: "grammar" as const,
    title: "Грамматика",
    topics: [topic("t1", "Артикли", 1), topic("t2", "Прошедшее время", 2)],
  },
  { key: "functions" as const, title: "Речевые функции", topics: [topic("t3", "Путешествия", 5)] },
];

// The keys and the taps of a live field are tested in a browser, in DictionaryScreen.screenshot.tsx.
describe("Combobox", () => {
  const field = (value = "") =>
    html(
      <Combobox
        label="Поиск"
        value={value}
        onValueChange={() => undefined}
        options={[{ id: "1", label: "la manta", hint: "одеяло" }]}
        onChoose={() => undefined}
        empty="Нет такого"
      />,
    );

  it("is a labelled combobox, with no list before the reader types", () => {
    const out = field();
    const [, id] = /<input[^>]*id="([^"]*)"/.exec(out)!;
    expect(out).toContain(`for="${id}"`);
    expect(out).toContain('role="combobox"');
    expect(out).toContain('aria-expanded="false"');
    expect(field("ma")).not.toContain('role="listbox"');
  });

  const list = { open: true, active: 0, count: 3 };

  it("moves over the rows by the arrows, round the ends", () => {
    expect(comboboxKey("ArrowDown", list)).toEqual({ active: 1 });
    expect(comboboxKey("ArrowUp", list)).toEqual({ active: 2 });
    expect(comboboxKey("ArrowDown", { ...list, active: 2 })).toEqual({ active: 0 });
  });

  it("opens a closed list by an arrow, at the first row or at the last one", () => {
    const closed = { ...list, open: false };
    expect(comboboxKey("ArrowDown", closed)).toEqual({ open: true, active: 0 });
    expect(comboboxKey("ArrowUp", closed)).toEqual({ open: true, active: 2 });
  });

  it("chooses the marked row by Enter, only while the list is open", () => {
    expect(comboboxKey("Enter", { ...list, active: 1 })).toEqual({ choose: 1 });
    expect(comboboxKey("Enter", { ...list, open: false })).toBeUndefined();
    expect(comboboxKey("Enter", { ...list, count: 0 })).toBeUndefined();
  });

  it("closes the list by Escape, then empties the field", () => {
    expect(comboboxKey("Escape", list)).toEqual({ open: false });
    expect(comboboxKey("Escape", { ...list, open: false })).toEqual({ clear: true });
  });

  it("leaves every other key to the field", () => {
    for (const key of ["a", "Tab", "Home", "ArrowLeft"])
      expect(comboboxKey(key, list), key).toBeUndefined();
    expect(comboboxKey("ArrowDown", { ...list, count: 0 })).toBeUndefined();
  });
});

describe("TopMenu", () => {
  const menu = (props: Partial<Parameters<typeof TopMenu>[0]> = {}) => ({
    profileId: "p1",
    profiles: PROFILES,
    lessons: LESSONS,
    textbook: [],
    email: "anna@example.com",
    onUpload: () => undefined,
    ...props,
  });
  const draw = (props: Partial<Parameters<typeof TopMenu>[0]> = {}, at = "/profiles/p1") =>
    html(
      <MemoryRouter initialEntries={[at]}>
        <TopMenu {...menu(props)} />
      </MemoryRouter>,
    );
  const trigger = (out: string, name: string) =>
    out.match(new RegExp(`<button[^>]*>(?=${name})`))![0];
  const link = (out: string, href: string) =>
    out.match(new RegExp(`<a[^>]*href="${href}"[^>]*>`))![0];

  it("shows the logo to the first page, «Конспекты», «Учебник», «Словарь», «Тренажёр» and the profile mark", () => {
    const out = draw();
    expect(out).toMatch(/<a[^>]*href="\/"[^>]*><span data-slot="logo"/);
    expect(out).toMatch(/<button[^>]*>Конспекты/);
    expect(out).toMatch(/<button[^>]*>Учебник/);
    expect(link(out, "/profiles/p1/dictionary")).not.toContain("aria-current");
    expect(out).toContain(">Словарь</a>");
    expect(out).toContain(">Тренажёр</a>");
    expect(link(out, "/profiles/p1/trainer")).not.toContain("aria-current");
    expect(out).not.toContain("скоро");
    expect(out).toMatch(/<span aria-hidden="true"[^>]*rounded-full[^>]*>A<\/span>/);
    expect(out).toContain("Мой профиль");
    // No list is open from the start.
    expect(out).not.toContain("Загрузить материал");
    expect(out).not.toContain("Выйти");
  });

  it("has no «Конспекты», no «Учебник» and no «Словарь» without a language", () => {
    const out = draw({ profileId: undefined, profiles: [] }, "/team/flows");
    expect(out).not.toContain("Конспекты");
    expect(out).not.toContain("Учебник");
    expect(out).not.toContain("Словарь");
    expect(out).toContain("Мой профиль");
  });

  it("marks «Конспекты» on a lesson and «Учебник» on the textbook and on a topic", () => {
    const onLesson = draw({}, "/profiles/p1/materials/m2");
    expect(trigger(onLesson, "Конспекты")).toContain('data-active=""');
    expect(trigger(onLesson, "Учебник")).not.toContain("data-active");
    for (const at of ["/profiles/p1/textbook", "/profiles/p1/textbook/t1"]) {
      const onTextbook = draw({}, at);
      expect(trigger(onTextbook, "Конспекты")).not.toContain("data-active");
      expect(trigger(onTextbook, "Учебник")).toContain('data-active=""');
    }
  });

  const off = /<span aria-disabled="true"[^>]*>Тренажёр<span[^>]*>скоро<\/span>/;

  it.each(["es", "sr", "en", "de", "fr", "it"] as const)("links «Тренажёр» for %s", (language) => {
    const out = draw({ profiles: [{ ...PROFILES[0]!, language }] });
    expect(link(out, "/profiles/p1/trainer")).toBeDefined();
    expect(out).not.toMatch(off);
  });

  it.each(["pt", "zh", "ja", "ko", "tr"] as const)("has «Тренажёр» off for %s", (language) => {
    const out = draw({ profiles: [{ ...PROFILES[0]!, language }] });
    expect(out).toMatch(off);
    expect(out).not.toContain("/trainer");
  });

  it("marks «Тренажёр», and no other item, on its page", () => {
    const out = draw({}, "/profiles/p1/trainer");
    expect(link(out, "/profiles/p1/trainer")).toContain('aria-current="page"');
    expect(trigger(out, "Конспекты")).not.toContain("data-active");
    expect(link(out, "/profiles/p1/dictionary")).not.toContain("aria-current");
  });

  it("marks «Словарь», and no other item, on the dictionary page", () => {
    const out = draw({}, "/profiles/p1/dictionary");
    expect(link(out, "/profiles/p1/dictionary")).toContain('aria-current="page"');
    expect(trigger(out, "Конспекты")).not.toContain("data-active");
    expect(trigger(out, "Учебник")).not.toContain("data-active");
  });

  it("opens «Учебник» with «Весь учебник», then the topics by section with their rules", () => {
    const out = draw({ defaultList: "textbook", textbook: SECTIONS }, "/profiles/p1/textbook/t2");
    const order = [
      "Весь учебник",
      "Грамматика",
      "Артикли",
      "1 правило",
      "Прошедшее время",
      "2 правила",
      "Речевые функции",
      "Путешествия",
      "5 правил",
    ].map((t) => out.indexOf(t));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order[0]).toBeGreaterThan(0);
    expect(link(out, "/profiles/p1/textbook/t2")).toContain('aria-current="page"');
    expect(link(out, "/profiles/p1/textbook/t1")).not.toContain("aria-current");
    expect(link(out, "/profiles/p1/textbook")).not.toContain("aria-current");
  });

  it("has «Весь учебник» in «Учебник» before the first material too", () => {
    const out = draw({ defaultList: "textbook" }, "/profiles/p1/textbook");
    expect(link(out, "/profiles/p1/textbook")).toContain('aria-current="page"');
  });

  it("opens «Конспекты» with «Загрузить материал», then every lesson", () => {
    const out = draw({ defaultList: "lessons" }, "/profiles/p1/materials/m2");
    const order = ["Загрузить материал", "Артикли", "Past Simple", "Времена"].map((t) =>
      out.indexOf(t),
    );
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order[0]).toBeGreaterThan(0);
    expect(link(out, "/profiles/p1/materials/m2")).toContain('aria-current="page"');
  });

  /** The texts of each lesson's row in the list of «Конспекты». */
  const lessonRows = (out: string) =>
    [...out.matchAll(/<a[^>]*href="[^"]*materials[^"]*"[^>]*>(.*?)<\/a>/g)].map((m) =>
      m[1]!
        .replace(/<[^>]*>/g, "|")
        .split("|")
        .filter(Boolean),
    );

  it("shows a ready lesson's number of topics, else its status, and no number of mistakes", () => {
    const out = draw({ defaultList: "lessons" });
    expect(lessonRows(out)).toEqual([
      ["Артикли", "идёт обработка"],
      ["Past Simple", "3 темы"],
      ["Времена", "ошибка"],
    ]);
  });

  it("shows one label while a sent lesson is not ready, and «загружается» before that", () => {
    const statuses = ["uploading", "uploaded", "queued", "processing"] as const;
    const lessons = statuses.map((status) => ({ ...lesson(status, status), status }));
    expect(lessonRows(draw({ defaultList: "lessons", lessons }))).toEqual([
      ["uploading", "загружается"],
      ["uploaded", "идёт обработка"],
      ["queued", "идёт обработка"],
      ["processing", "идёт обработка"],
    ]);
  });

  it("opens «Мой профиль» with the email, the languages and «Выйти»", () => {
    const out = draw({ defaultList: "account", signOut: <b>Выйти</b> });
    expect(out).toContain("anna@example.com");
    expect(out).toContain(">Язык<");
    expect(link(out, "/profiles/p1")).toContain('aria-current="page"');
    expect(out).toContain('>Английский<span aria-hidden="true">✓</span></a>');
    expect(link(out, "/profiles/p2")).not.toContain("aria-current");
    expect(out).toMatch(/<a[^>]*href="\/profiles\/p2"[^>]*>Испанский<\/a>/);
    expect(out).toMatch(/<a[^>]*href="\/languages"[^>]*>\+ Добавить новый язык<\/a>/);
    expect(out).toContain("<b>Выйти</b>");
    expect(out).not.toContain("Команда");
  });

  it("shows the first name and its letter, else the email", () => {
    const named = draw({ defaultList: "account", firstName: "Юля" });
    expect(named).toContain(">Юля<");
    expect(named).not.toContain("anna@example.com");
    expect(named).toMatch(/<span aria-hidden="true"[^>]*rounded-full[^>]*>Ю<\/span>/);
    for (const firstName of [null, "", "  "]) {
      const out = draw({ defaultList: "account", firstName });
      expect(out).toContain(">anna@example.com<");
      expect(out).toMatch(/<span aria-hidden="true"[^>]*rounded-full[^>]*>A<\/span>/);
    }
  });

  it("leads from «Мой профиль» to «Мои данные» and marks that page", () => {
    const elsewhere = draw({ defaultList: "account" });
    expect(link(elsewhere, "/account")).not.toContain("aria-current");
    const there = draw({ defaultList: "account" }, "/account");
    expect(there).toMatch(/<a[^>]*href="\/account"[^>]*>Мои данные<\/a>/);
    expect(link(there, "/account")).toContain('aria-current="page"');
    expect(trigger(there, "<span")).toContain('data-active=""');
  });

  it("shows the «Команда» links in «Мой профиль» to an account with team access", () => {
    const out = draw({ defaultList: "account", team: true });
    expect(out).toContain(">Команда<");
    for (const to of ["flows", "costs", "map", "standards", "settings"])
      expect(out).toContain(`href="/team/${to}"`);
  });

  it("draws each list as a glass panel", () => {
    for (const defaultList of ["lessons", "textbook", "account"] as const)
      expect(draw({ defaultList })).toMatch(/<div[^>]*class="[^"]*bg-glass [^"]*rounded-panel/);
  });

  // TopMenu reads the address, so the test calls it inside a component that stands in a router.
  const called = (props: Partial<Parameters<typeof TopMenu>[0]>) => {
    let tree: ReactElement<Record<string, unknown>>[] = [];
    function Probe() {
      tree = elements(TopMenu(menu(props)));
      return null;
    }
    html(
      <MemoryRouter>
        <Probe />
      </MemoryRouter>,
    );
    return tree;
  };

  it("has three lists, «Конспекты», «Учебник» and «Мой профиль»", () => {
    const tree = called({});
    expect(tree.filter((e) => e.type === NavigationMenuTrigger)).toHaveLength(3);
    expect(tree.filter((e) => e.type === NavigationMenuContent)).toHaveLength(3);
  });

  it("has the theme button just left of «Мой профиль», with a moon in the light theme", () => {
    for (const props of [{}, { profileId: undefined, profiles: [] }]) {
      const out = draw(props);
      const [button] = out.match(
        /<button[^>]*aria-label="Включить тёмную тему"[^>]*>.*?<\/button>/,
      )!;
      expect(button).toContain("rounded-full");
      expect(button).toContain("<path");
      expect(button).not.toContain("<circle");
      const after = out.slice(out.indexOf(button) + button.length);
      expect(after).toContain("Мой профиль");
      expect(after).not.toContain(">Тренажёр");
    }
  });

  it("switches the theme on a press, and then shows a sun or a moon that leads back", () => {
    const dataset: { theme?: string } = {};
    vi.stubGlobal("document", { documentElement: { dataset } });
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => undefined });
    // The menu draws the button as a part of its own, so the test calls that part too.
    const part = called({}).find(
      (e) => typeof e.type === "function" && e.type.name === "ThemeButton",
    )!;
    const button = () => {
      let tree: ReactElement<Record<string, unknown>>[] = [];
      function Probe() {
        tree = elements((part.type as () => ReactNode)());
        return null;
      }
      html(<Probe />);
      return tree.find((e) => e.type === Button)!.props as {
        "aria-label": string;
        onClick: () => void;
        children: ReactNode;
      };
    };
    const sun = () => elements(button().children).some((e) => e.type === "circle");

    expect(button()["aria-label"]).toBe("Включить тёмную тему");
    button().onClick();
    expect(dataset.theme).toBe("dark");
    expect(button()["aria-label"]).toBe("Включить светлую тему");
    expect(sun()).toBe(true);
    button().onClick();
    expect(dataset.theme).toBe("light");
    expect(button()["aria-label"]).toBe("Включить тёмную тему");
    expect(sun()).toBe(false);
    vi.unstubAllGlobals();
  });

  // Only «Учебник» does something on a click.
  const textbookTrigger = (props: Partial<Parameters<typeof TopMenu>[0]> = {}) =>
    called(props).find((e) => e.type === NavigationMenuTrigger && "onClick" in e.props)!.props as {
      onPointerDown: (event: { pointerType: string }) => void;
      onClick: (event: { detail: number; preventDefault: () => void }) => void;
      onPointerEnter: () => void;
      onFocus: () => void;
    };

  it("opens the whole textbook on a mouse click on «Учебник», the list on a tap or a key", () => {
    /** A press by the pointer, if any, then the click. */
    const click = (pointerType: string | undefined, detail: number) => {
      const { onPointerDown, onClick } = textbookTrigger();
      const preventDefault = vi.fn();
      if (pointerType !== undefined) onPointerDown({ pointerType });
      onClick({ detail, preventDefault });
      return preventDefault;
    };
    navigate.mockClear();
    for (const [pointerType, detail] of [
      ["touch", 1],
      ["pen", 1],
      [undefined, 0],
      ["mouse", 0],
    ] as const)
      expect(click(pointerType, detail)).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    // The list stays closed: the click does not reach the part that opens it.
    expect(click("mouse", 1)).toHaveBeenCalledOnce();
    expect(navigate.mock.calls).toEqual([["/profiles/p1/textbook"]]);
  });

  it("reports the pointer and the focus on «Учебник», so its list can be read again", () => {
    const onTextbookIntent = vi.fn();
    const { onPointerEnter, onFocus } = textbookTrigger({ onTextbookIntent });
    onPointerEnter();
    onFocus();
    expect(onTextbookIntent).toHaveBeenCalledTimes(2);
  });

  it("reports the pointer and the focus on «Мой профиль» of a Team account, to load early", () => {
    const account = (team: boolean, onTeamIntent: () => void) =>
      called({ team, onTeamIntent })
        .filter((e) => e.type === NavigationMenuTrigger)
        .at(-1)!.props as { onPointerEnter: () => void; onFocus: () => void };
    const onTeamIntent = vi.fn();
    account(true, onTeamIntent).onPointerEnter();
    account(true, onTeamIntent).onFocus();
    expect(onTeamIntent.mock.calls).toEqual([["/team"], ["/team"]]);
    const other = vi.fn();
    account(false, other).onFocus();
    expect(other).not.toHaveBeenCalled();
  });
});

describe("LessonList", () => {
  it("opens the upload window from «Загрузить материал»", () => {
    const onUpload = vi.fn();
    const button = elements(LessonList({ profileId: "p1", lessons: [], onUpload })).find(
      (e) => e.type === "button",
    )!;
    (button.props["onClick"] as () => void)();
    expect(onUpload).toHaveBeenCalledOnce();
  });
});

describe("AccountList", () => {
  it("reports the pointer and the focus on «Карта системы», so its page can load early", () => {
    const onTeamIntent = vi.fn();
    const tree = elements(AccountList({ profiles: [], team: true, onTeamIntent }));
    const link = tree.find((e) => e.props["to"] === "/team/map")!.props as {
      onPointerEnter: () => void;
      onFocus: () => void;
    };
    link.onPointerEnter();
    link.onFocus();
    expect(onTeamIntent.mock.calls).toEqual([["/team/map"], ["/team/map"]]);
    expect(tree.some((e) => e.type === NavigationMenuLink)).toBe(true);
  });
});

describe("Fork", () => {
  const branch = (label: string) => ({ label, form: `форма ${label}`, example: <b>{label}</b> });

  it("shows the question and a branch with its form and example for each answer", () => {
    const out = html(<Fork question="О чём говорю?" branches={[branch("а"), branch("б")]} />);
    expect(out).toContain("О чём говорю?");
    expect(out).toContain("форма а");
    expect(out).toContain("<b>б</b>");
    expect(out.match(/<path/g)).toHaveLength(2);
    expect(out).toContain("grid-cols-2");
  });

  it("puts three branches one under another on a phone, with no lines there", () => {
    const out = html(<Fork question="?" branches={[branch("а"), branch("б"), branch("в")]} />);
    expect(out).toContain("grid-cols-1 sm:grid-cols-3");
    expect(out).toContain("hidden sm:block");
  });

  it("puts three branches side by side by its own width in a column", () => {
    const out = html(
      <Fork question="?" fit="box" branches={[branch("а"), branch("б"), branch("в")]} />,
    );
    expect(out).toContain("@container");
    expect(out).toContain("grid-cols-1 @md:grid-cols-3");
    expect(out).toContain("hidden @md:block");
  });

  it("shows a branch with no example", () => {
    const out = html(<Fork question="?" branches={[{ label: "а", form: "sam" }]} />);
    expect(out).toMatch(/>sam<\/span><\/li>/);
  });
});

describe("Formula", () => {
  it("joins the parts with «+» and leads to the result with «→»", () => {
    const out = html(
      <Formula
        parts={[
          { text: "haber", main: false },
          { text: "-ado", main: true },
        ]}
        result="he hablado"
      />,
    );
    expect(out.indexOf("haber")).toBeLessThan(out.indexOf(">+<"));
    expect(out.indexOf(">+<")).toBeLessThan(out.indexOf("-ado"));
    expect(out.indexOf(">→<")).toBeLessThan(out.indexOf("he hablado"));
  });

  it("has no arrow with no result", () => {
    expect(html(<Formula parts={[{ text: "haber", main: false }]} />)).not.toContain("→");
  });
});

describe("Picture", () => {
  const out = html(
    <Picture
      marks={[
        { place: "on", form: "encima de", caption: "на" },
        { place: "towards", form: "venir", caption: "сюда" },
      ]}
    />,
  );

  it("shows a drawing with its form and caption for each word", () => {
    expect(out.match(/<svg/g)).toHaveLength(2);
    expect(out).toContain(">encima de<");
    expect(out).toContain(">сюда<");
  });

  it("shows a small drawing beside its words in the layout «row»", () => {
    const row = html(<Picture layout="row" marks={[{ place: "on", form: "na", caption: "на" }]} />);
    expect(row).toContain("flex items-center");
    expect(row).toContain('class="h-10 w-12 shrink-0"');
  });

  it("describes the drawings in words for a screen reader", () => {
    expect(out).toContain('<figcaption class="sr-only">');
    expect(out).toContain("encima de — на: точка на предмете; venir — сюда: стрелка к человеку");
    expect(out).toContain('aria-hidden="true"');
  });
});

describe("Scale", () => {
  it("lists the steps from the strongest tone to the faintest one", () => {
    const step = (form: string) => ({ form, caption: "" });
    const out = html(<Scale steps={[step("siempre"), step("a veces"), step("nunca")]} />);
    expect(out.indexOf("siempre")).toBeLessThan(out.indexOf("nunca"));
    expect(out).toMatch(/border-primary".*border-primary\/40".*border-primary\/12"/);
  });

  it("turns from left to right by its own width in a column", () => {
    const out = html(<Scale fit="box" steps={[{ form: "uvek", caption: "" }]} />);
    expect(out).toContain("@container");
    expect(out).toContain("@md:flex-row");
    expect(out).not.toContain("sm:");
  });
});

describe("RuleCheck", () => {
  const never = () => new Promise<never>(() => undefined);

  it("shows the button «Здесь ошибка» only, and hides it on paper", () => {
    const out = html(<RuleCheck check={never} takeBack={never} />);
    expect(out).toContain(">Здесь ошибка<");
    expect(out).toContain('aria-expanded="false"');
    expect(out).toContain("print:hidden");
    expect(out).not.toContain("Что не так?");
    expect(out).not.toContain("Вернуть, как было");
  });

  it("offers «Вернуть, как было» for a fix that can be taken back", () => {
    const out = html(<RuleCheck checkId="c1" check={never} takeBack={never} />);
    expect(out).toContain(">Вернуть, как было<");
  });

  it("shows the answer of a fix and what changed", () => {
    const out = html(
      <RuleCheckOutcome
        status="fixed"
        text="О месте говорит estar."
        changes={[{ before: "ser о месте", after: "estar о месте" }, { after: "Новая строка" }]}
      />,
    );
    expect(out).toContain("О месте говорит estar.");
    expect(out).toContain("Что изменилось");
    expect(out).toContain("Было: ser о месте");
    expect(out).toContain("Стало: estar о месте");
    expect(out).toContain("Стало: Новая строка");
    expect(out.split("Было:")).toHaveLength(2);
    expect(out).not.toContain("Повторить");
  });

  it("offers «Повторить» after a failure only", () => {
    const retry = () => undefined;
    expect(html(<RuleCheckOutcome status="failed" text="Нет." onRetry={retry} />)).toContain(
      ">Повторить<",
    );
    for (const status of ["right", "limit", "changed", "restored"] as const) {
      const out = html(<RuleCheckOutcome status={status} text="Ответ." onRetry={retry} />);
      expect(out).toContain("Ответ.");
      expect(out).not.toContain("Повторить");
    }
  });
});
