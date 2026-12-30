import { type ReactElement, type ReactNode, isValidElement, useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { PRODUCT_NAME } from "@/lib/product.ts";
import { Button } from "../ui/button.tsx";
import { Progress } from "../ui/progress.tsx";
import { ShareBar } from "../ui/share-bar.tsx";
import { AccountWindow } from "./account-window.tsx";
import { AppShell } from "./app-shell.tsx";
import { Banner } from "./banner.tsx";
import { Cell, CellRow } from "./cell-row.tsx";
import { CentredPage } from "./centred-page.tsx";
import { CircledButton } from "./circled.tsx";
import { Combobox, comboboxKey } from "./combobox.tsx";
import { DataTable } from "./data-table.tsx";
import { DetailPage } from "./detail-page.tsx";
import { penFrame, penLine } from "./doodle-art.ts";
import { Doodles, Hatching } from "./doodles.tsx";
import {
  FixNumber,
  PenFrame,
  PenRows,
  PenStrike,
  PenWrite,
  Struck,
  Tick,
  TickBox,
} from "./drawn.tsx";
import { EditableText } from "./editable-text.tsx";
import { EmptyState } from "./empty-state.tsx";
import { EntryField, EntrySheet } from "./entry-sheet.tsx";
import { Fork } from "./fork.tsx";
import { Formula } from "./formula.tsx";
import { Glass, glassClass } from "./glass.tsx";
import { LetterCells } from "./letter-cells.tsx";
import { ListPage } from "./list-page.tsx";
import { Loading } from "./loading.tsx";
import { Logo } from "./logo.tsx";
import { NotebookCover } from "./notebook-cover.tsx";
import { PageHeader } from "./page-header.tsx";
import { Pen, inkPath, putsPenBack } from "./pen.tsx";
import { Picker, PickerList, filterItems } from "./picker.tsx";
import { Picture } from "./picture.tsx";
import { Questions } from "./questions.tsx";
import { RuleCheck, RuleCheckOutcome } from "./rule-check.tsx";
import { Scale } from "./scale.tsx";
import { Section } from "./section.tsx";
import { Slider } from "./slider.tsx";
import { Spread, SpreadBar, SpreadRow, SpreadTitle } from "./spread.tsx";
import { StatusBadge } from "./status-badge.tsx";
import { Toast } from "./toast.tsx";
import { TopMenu } from "./top-menu.tsx";
import { UnderlineTabs } from "./underline-tabs.tsx";

const html = renderToStaticMarkup;

describe("Loading", () => {
  it("shows the text «Загрузка…»", () => {
    expect(html(<Loading />)).toContain(">Загрузка…<");
  });
});

describe("Doodles", () => {
  it("is a layer hidden from a screen reader, clicks and paper, empty before the browser", () => {
    const out = html(<Doodles screen="lesson" place="both" />);
    expect(out).toMatch(/^<div data-slot="doodles" aria-hidden="true" class="[^"]*"><\/div>$/);
    expect(out).toContain("pointer-events-none");
    expect(out).toContain("print:hidden");
  });
});

describe("Hatching", () => {
  it("is a box hidden from a screen reader, clicks and paper, with no square before the browser", () => {
    const out = html(<Hatching />);
    expect(out).toMatch(/^<div data-slot="hatching" aria-hidden="true" class="[^"]*">/);
    expect(out).toContain("pointer-events-none");
    expect(out).toContain("print:hidden");
    expect(out).not.toContain("<path");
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

  it("gives a title of the Learner the look of a sheet", () => {
    const out = html(<PageHeader size="sheet" title="Мои данные" />);
    for (const name of ["font-extrabold", "text-4xl", "spread:text-5xl"])
      expect(out).toContain(name);
    expect(html(<PageHeader title="Материалы" />)).not.toContain("font-extrabold");
  });

  it("prints a title of the Learner in the size it had on paper", () => {
    const out = html(<PageHeader size="sheet" title="Мои данные" />);
    for (const name of ["print:text-2xl", "print:leading-8"]) expect(out).toContain(name);
    for (const name of ["print:text-3xl", "print:leading-10"]) expect(out).not.toContain(name);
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

  it("gives its title the size it is asked for", () => {
    const out = html(
      <DetailPage title="Мои данные" titleSize="sheet">
        тело
      </DetailPage>,
    );
    expect(out).toContain("spread:text-5xl");
    expect(html(<DetailPage title="Материал">тело</DetailPage>)).not.toContain("spread:text-5xl");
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

  it("writes the name in the colour of the cover on the cover", () => {
    expect(html(<Logo tone="cover" />)).toContain("text-on-cover");
    expect(html(<Logo />)).not.toContain("text-on-cover");
  });
});

describe("Glass", () => {
  it("draws a box of plain paper with a line round it, and no glass", () => {
    const out = html(<Glass>тело</Glass>);
    for (const name of ["bg-card", "border-border", "rounded-panel"]) {
      expect(out, name).toContain(name);
    }
    expect(out).toContain("тело");
    expect(glassClass).not.toMatch(/blur|glass-line|bg-glass/);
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
    expect(out).toContain("sheet-grid");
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
    expect(out).not.toContain("sheet-grid");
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

  it("shows the cover behind the menu, and a screen on one sheet of paper", () => {
    expect(header.match(/<header[^>]*>/)![0]).toContain("bg-cover");
    expect(out).toMatch(/<div data-slot="page" class="sheet-page[^"]*">экран<\/div>/);
  });

  it("gives the menu and the content one maximum width", () => {
    expect(out.match(/max-w-324/g)).toHaveLength(2);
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
    name: "anna@example.com",
    ...props,
  });
  const draw = (props: Partial<Parameters<typeof TopMenu>[0]> = {}, at = "/profiles/p1") =>
    html(
      <MemoryRouter initialEntries={[at]}>
        <TopMenu {...menu(props)} />
      </MemoryRouter>,
    );
  const trigger = (out: string) => out.match(/<button[^>]*aria-haspopup="dialog"[^>]*>/)![0];
  const link = (out: string, href: string) =>
    out.match(new RegExp(`<a[^>]*href="${href}"[^>]*>`))![0];

  it("shows the logo to the first page, a tab for each of the four pages and the name", () => {
    // On a page of none of the four, so no tab is marked.
    const out = draw({}, "/account");
    expect(out).toMatch(/<a[^>]*href="\/"[^>]*><span data-slot="logo"/);
    for (const [name, href] of [
      ["Конспекты", "/profiles/p1"],
      ["Учебник", "/profiles/p1/textbook"],
      ["Словарь", "/profiles/p1/dictionary"],
      ["Тренажёр", "/profiles/p1/trainer"],
    ]) {
      expect(out).toContain(`>${name}</a>`);
      expect(link(out, href!)).not.toContain("aria-current");
    }
    expect(out).not.toContain("скоро");
    expect(out).toMatch(/<span aria-hidden="true"[^>]*rounded-full[^>]*>A<\/span>/);
    expect(out).toContain(">anna@example.com<");
    // The window is not open from the start.
    expect(out).not.toContain("Мои данные и пароль");
    expect(out).not.toContain("Тёмная тема");
  });

  it("has no «Конспекты», no «Учебник» and no «Словарь» without a language", () => {
    const out = draw({ profileId: undefined, profiles: [] }, "/team/flows");
    expect(out).not.toContain("Конспекты");
    expect(out).not.toContain("Учебник");
    expect(out).not.toContain("Словарь");
    expect(out).toContain(">anna@example.com<");
  });

  it("marks «Конспекты» on a lesson and «Учебник» on the textbook and on a topic", () => {
    const onLesson = draw({}, "/profiles/p1/materials/m2");
    expect(link(onLesson, "/profiles/p1")).toContain('aria-current="page"');
    expect(link(onLesson, "/profiles/p1/textbook")).not.toContain("aria-current");
    for (const at of ["/profiles/p1/textbook", "/profiles/p1/textbook/t1"]) {
      const onTextbook = draw({}, at);
      expect(link(onTextbook, "/profiles/p1")).not.toContain("aria-current");
      expect(link(onTextbook, "/profiles/p1/textbook")).toContain('aria-current="page"');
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
    expect(link(out, "/profiles/p1")).not.toContain("aria-current");
    expect(link(out, "/profiles/p1/dictionary")).not.toContain("aria-current");
  });

  it("marks «Словарь», and no other item, on the dictionary page", () => {
    const out = draw({}, "/profiles/p1/dictionary");
    expect(link(out, "/profiles/p1/dictionary")).toContain('aria-current="page"');
    expect(link(out, "/profiles/p1")).not.toContain("aria-current");
    expect(link(out, "/profiles/p1/textbook")).not.toContain("aria-current");
  });

  it("has «Уроки» and «Журнал» of the class on the Tutor side, and no other tab", () => {
    const cabinet = { tutorSide: true, classId: "c1", profileId: undefined };
    const onLessons = draw(cabinet, "/tutor/classes/c1/lessons/m1");
    expect(onLessons).toMatch(/<a[^>]*href="\/tutor"[^>]*><span data-slot="logo"/);
    expect(link(onLessons, "/tutor/classes/c1")).toContain('aria-current="page"');
    expect(link(onLessons, "/tutor/classes/c1/journal")).not.toContain("aria-current");
    for (const word of ["Конспекты", "Учебник", "Словарь", "Тренажёр", "скоро"])
      expect(onLessons).not.toContain(word);
    const inJournal = draw(cabinet, "/tutor/classes/c1/journal");
    expect(link(inJournal, "/tutor/classes/c1/journal")).toContain('aria-current="page"');
    expect(link(inJournal, "/tutor/classes/c1")).not.toContain("aria-current");
  });

  it("has no tabs on the Tutor side before the first class", () => {
    const out = draw({ tutorSide: true, profileId: undefined }, "/tutor");
    for (const word of ["Уроки", "Журнал", "Тренажёр"]) expect(out).not.toContain(word);
  });

  it("marks the name on «Мои данные» and on a Team page", () => {
    for (const at of ["/account", "/team/flows"])
      expect(trigger(draw({}, at))).toContain('data-active=""');
    expect(trigger(draw())).not.toContain("data-active");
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

  it("reports the pointer and the focus on the name of a Team account, to load early", () => {
    const name = (team: boolean, onTeamIntent: () => void) =>
      called({ team, onTeamIntent }).find((e) => e.props["variant"] === "account")!.props as {
        onPointerEnter: () => void;
        onFocus: () => void;
      };
    const onTeamIntent = vi.fn();
    name(true, onTeamIntent).onPointerEnter();
    name(true, onTeamIntent).onFocus();
    expect(onTeamIntent.mock.calls).toEqual([["/team"], ["/team"]]);
    const other = vi.fn();
    name(false, other).onFocus();
    expect(other).not.toHaveBeenCalled();
  });
});

describe("AccountWindow", () => {
  type Props = Parameters<typeof AccountWindow>[0];
  const CLASS = {
    id: "p3",
    language: "es" as const,
    name: "Испанский",
    createdAt: "2026-03-03T08:00:00Z",
    classroomId: "c1",
    className: "Испанский A2",
    tutorName: "Анна",
  };
  const draw = (props: Partial<Props> = {}, at = "/profiles/p1") =>
    html(
      <MemoryRouter initialEntries={[at]}>
        <AccountWindow name="Юля" profiles={PROFILES} currentId="p1" {...props} />
      </MemoryRouter>,
    );
  const link = (out: string, href: string) =>
    out.match(new RegExp(`<a[^>]*href="${href}"[^>]*>`))![0];
  const languages = [{ code: "fr" as const, name: "Французский" }];

  it("shows the letter, the name, the role, the languages and what the account can do", () => {
    const out = draw({ languages, signOut: <b>Выйти из аккаунта</b> });
    expect(out).toMatch(/<span aria-hidden="true"[^>]*rounded-full[^>]*>Ю<\/span>/);
    expect(out).toContain(">Юля<");
    expect(out).toContain(">Ученик<");
    expect(out).toContain(">Мои языки<");
    expect(link(out, "/profiles/p1")).toContain('aria-current="page"');
    expect(link(out, "/profiles/p2")).not.toContain("aria-current");
    expect(out).toContain("+ Добавить язык");
    expect(link(out, "/account")).not.toContain("aria-current");
    expect(out).toContain("Мои данные и пароль");
    expect(out).toContain("Тёмная тема");
    expect(out).toContain("<b>Выйти из аккаунта</b>");
    for (const word of ["Мои классы", "Команда", "Вернуться в кабинет"])
      expect(out).not.toContain(word);
  });

  it("has no «+ Добавить язык» for a person with every offered language", () => {
    expect(draw({ languages: [] })).not.toContain("Добавить");
  });

  it("shows a class learner the classes, each with its Tutor, and no languages", () => {
    const out = draw({ profiles: [], classes: [CLASS], currentId: "p3", languages });
    expect(out).toContain(">Мои классы<");
    expect(out).toContain("Испанский A2 · Анна");
    expect(link(out, "/profiles/p3")).toContain('aria-current="page"');
    expect(out).toContain("Чтобы добавить ещё один класс, откройте ссылку от преподавателя.");
    expect(out).not.toContain("Мои языки");
    expect(out).not.toContain("Добавить язык");
  });

  it("shows both groups, and marks a notebook from a former class «только чтение»", () => {
    const former = { ...PROFILES[1]!, id: "p4", readOnly: true, formerClass: "Испанский A2" };
    const out = draw({ profiles: [...PROFILES, former], classes: [CLASS] });
    expect(out).toContain(">Мои языки<");
    expect(out).toContain(">Мои классы<");
    expect(out).toContain("Испанский · из класса «Испанский A2»");
    expect(out).toContain(">только чтение<");
  });

  it("lists no language and no class on the Tutor side", () => {
    const out = draw({ tutorSide: true, tutor: true, classes: [CLASS], languages });
    expect(out).toContain(">Преподаватель<");
    for (const word of ["Мои языки", "Мои классы", "Добавить", "Вернуться в кабинет"])
      expect(out).not.toContain(word);
  });

  it("leads a Tutor on the learner side back to the cabinet", () => {
    const out = draw({ tutor: true });
    expect(link(out, "/tutor")).toBeDefined();
    expect(out).toContain(">Вернуться в кабинет<");
  });

  it("asks which language to add in place of the lists, with «Назад»", () => {
    const out = draw({ languages, defaultAdding: true, problem: "Не получилось." });
    expect(out).toContain("Какой язык добавить?");
    expect(out).toContain(">Французский<");
    expect(out).toContain(">Назад<");
    expect(out).toContain("Не получилось.");
    expect(out).not.toContain("Мои языки");
  });

  it("marks «Мои данные и пароль» on its page", () => {
    expect(link(draw({ onMyData: true }, "/account"), "/account")).toContain('aria-current="page"');
  });

  it("shows the «Команда» links to an account with team access", () => {
    const out = draw({ team: true });
    expect(out).toContain(">Команда<");
    for (const to of ["flows", "costs", "map", "standards", "settings"])
      expect(out).toContain(`href="/team/${to}"`);
  });

  const parts = (props: Partial<Props> = {}) =>
    elements(AccountWindow({ name: "Юля", profiles: [], ...props }));

  it("reports the pointer and the focus on «Карта системы», so its page can load early", () => {
    const onTeamIntent = vi.fn();
    const map = parts({ team: true, onTeamIntent }).find((e) => e.props["to"] === "/team/map")!
      .props as { onPointerEnter: () => void; onFocus: () => void };
    map.onPointerEnter();
    map.onFocus();
    expect(onTeamIntent.mock.calls).toEqual([["/team/map"], ["/team/map"]]);
  });

  it("switches the theme on a press, and then names the theme that leads back", () => {
    const dataset: { theme?: string } = {};
    vi.stubGlobal("document", { documentElement: { dataset } });
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => undefined });
    // The window draws the button as a part of its own, so the test calls that part too.
    const part = parts().find(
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
        onClick: () => void;
        children: ReactNode;
      };
    };

    expect(button().children).toBe("Тёмная тема");
    button().onClick();
    expect(dataset.theme).toBe("dark");
    expect(button().children).toBe("Светлая тема");
    button().onClick();
    expect(dataset.theme).toBe("light");
    expect(button().children).toBe("Тёмная тема");
    vi.unstubAllGlobals();
  });
});

describe("EditableText", () => {
  const field = (value: string, onChange: (value: string) => void = () => undefined) =>
    elements(EditableText({ value, label: "Перевод", onChange })).find(
      (e) => e.type === "textarea",
    )!.props as {
      onChange: (event: { target: { value: string } }) => void;
      onKeyDown: (event: {
        key: string;
        preventDefault: () => void;
        currentTarget: { blur: () => void };
      }) => void;
    };

  it("is a field named by its label, over its own text", () => {
    const out = html(<EditableText value="дом" label="Перевод" onChange={() => undefined} />);
    expect(out).toMatch(/<textarea[^>]*aria-label="Перевод"[^>]*>дом<\/textarea>/);
    expect(out).toMatch(/<span aria-hidden="true"[^>]*>дом<\/span>/);
  });

  it("keeps a pasted text to one paragraph", () => {
    const onChange = vi.fn();
    field("", onChange).onChange({ target: { value: "один\n\n два" } });
    expect(onChange).toHaveBeenCalledWith("один два");
  });

  it("is left by Enter, which adds no line", () => {
    const event = { key: "Enter", preventDefault: vi.fn(), currentTarget: { blur: vi.fn() } };
    field("дом").onKeyDown(event);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(event.currentTarget.blur).toHaveBeenCalled();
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

  it("leaves words that can be pressed in reach of a screen reader, with the same description", () => {
    const shown = { form: <button type="button">venir</button>, caption: "сюда" };
    const pressed = html(
      <Picture marks={[{ place: "towards", form: "venir", caption: "сюда", shown }]} />,
    );
    expect(pressed).toContain('<button type="button">venir</button>');
    expect(pressed).toContain("venir — сюда: стрелка к человеку");
    expect(pressed).not.toContain('<div aria-hidden="true"');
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
        text="О месте говорит estoy."
        changes={[{ before: "soy о месте", after: "estoy о месте" }, { after: "Новая строка" }]}
      />,
    );
    expect(out).toContain("О месте говорит estoy.");
    expect(out).toContain("Что изменилось");
    expect(out).toContain("Было: soy о месте");
    expect(out).toContain("Стало: estoy о месте");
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

describe("PickerList", () => {
  const rows = (count: number) =>
    Array.from({ length: count }, (_, i) => ({ id: String(i), label: `Тема ${i}` }));
  const draw = (items: Parameters<typeof PickerList>[0]["items"]) =>
    html(
      <MemoryRouter>
        <PickerList items={items} />
      </MemoryRouter>,
    );

  it("has a search box above more than 12 rows only, and scrolls the rows", () => {
    expect(draw(rows(12))).not.toContain("<input");
    const out = draw(rows(13));
    expect(out).toContain('aria-label="Найти в списке"');
    expect(out).toMatch(/data-slot="picker-rows" class="[^"]*overflow-y-auto/);
  });

  it("shows each row with its full name and hint, and marks the current one", () => {
    const out = draw([
      { id: "a", label: "Урок 2. Die Sehenswürdigkeiten", hint: "2 темы", to: "/a", current: true },
      { id: "b", label: "Урок 1. Глаголы" },
    ]);
    const link = out.match(/<a[^>]*>/)![0];
    expect(link).toContain('href="/a"');
    expect(link).toContain('aria-current="true"');
    expect(out).toContain("Урок 2. Die Sehenswürdigkeiten");
    expect(out).toContain("2 темы");
    expect(out.match(/<button[^>]*>/)![0]).not.toContain("aria-current");
  });

  it("draws the hint of the current row in the ink, and the other hints muted", () => {
    const out = draw([
      { id: "a", label: "Урок 2", hint: "2 темы", current: true },
      { id: "b", label: "Урок 1", hint: "3 темы" },
    ]);
    // tokens.test.ts checks the ink on the marker; the muted colour has no contrast of 4.5 there.
    expect(out).toMatch(/class="[^"]*text-foreground[^"]*">2 темы</);
    expect(out).toMatch(/class="[^"]*text-muted-foreground[^"]*">3 темы</);
  });

  it("puts the name of a group over its rows", () => {
    const out = draw([
      { id: "a", label: "Быть", group: "Грамматика" },
      { id: "b", label: "Иметь", group: "Грамматика" },
      { id: "c", label: "В кафе", group: "Речевые функции" },
    ]);
    expect(out.match(/>Грамматика</g)).toHaveLength(1);
    expect(out.indexOf("Иметь")).toBeLessThan(out.indexOf("Речевые функции"));
  });

  it("finds a row by its name or hint, with no regard to case and accents", () => {
    const items = [
      { id: "1", label: "Über uns" },
      { id: "2", label: "Прошедшее время", hint: "3 темы" },
      { id: "3", label: "Ђаци у школи" },
    ];
    expect(filterItems(items, "uber")).toEqual([items[0]]);
    expect(filterItems(items, "ПРОШЕД")).toEqual([items[1]]);
    expect(filterItems(items, "3 тем")).toEqual([items[1]]);
    expect(filterItems(items, "ђаци")).toEqual([items[2]]);
    expect(filterItems(items, "  ")).toBe(items);
    expect(filterItems(items, "нет такой")).toEqual([]);
  });
});

// Opening, Esc and a click outside are tested in a browser, in MaterialCard.screenshot.tsx.
describe("Picker", () => {
  it("is a button with its words and a wave under them, closed at the start", () => {
    const out = html(<Picker items={[{ id: "a", label: "Строка" }]}>Урок 3</Picker>);
    expect(out).toContain('aria-expanded="false"');
    expect(out).toContain("Урок 3");
    expect(out).toContain('data-slot="wave"');
    expect(out).not.toContain("Строка");
  });
});

describe("Spread", () => {
  it("draws two squared sheets with a fold, or one column with none", () => {
    const out = html(<Spread>тело</Spread>);
    expect(out).toContain("sheet-grid");
    expect(out).toContain('data-slot="spread-fold"');
    expect(html(<Spread fold={false}>тело</Spread>)).not.toContain("spread-fold");
  });

  // The height itself is tested in a browser, in spread.screenshot.tsx.
  it("keeps the least height of a sheet on a screen, not on paper", () => {
    const out = html(<Spread>тело</Spread>);
    for (const name of ["min-h-sheet", "spread:min-h-open-sheet", "print:min-h-0"])
      expect(out).toContain(name);
  });

  it("puts two halves side by side where the window is wide, and leaves one off paper", () => {
    const out = html(<SpreadRow left="правило" right="пример" printsRight={false} />);
    expect(out.match(/spread:basis-1\/2/g)).toHaveLength(2);
    expect(out.indexOf("правило")).toBeLessThan(out.indexOf("пример"));
    expect(out).toContain("print:hidden");
    expect(out).not.toContain("border-t ");
  });

  // Where the two lines stand is tested in a browser, in spread.screenshot.tsx.
  it("draws a line over each half of a ruled row, apart from the halves", () => {
    const out = html(<SpreadRow ruled left="правило" right="пример" />);
    const lines = out.slice(out.indexOf('data-slot="spread-lines"'), out.indexOf("правило"));
    expect(lines).toContain('aria-hidden="true"');
    expect(lines.match(/border-t /g)).toHaveLength(2);
    expect(out.match(/border-t /g)).toHaveLength(2);
  });

  // The band and the width of the name are tested in a browser, in spread.screenshot.tsx.
  it("puts the name of a topic on the marker band, with its own heading", () => {
    const out = html(
      <SpreadTitle>
        <h2>Тема</h2>
      </SpreadTitle>,
    );
    expect(out).toMatch(
      /^<div data-slot="spread-title" data-fold="true" class="stroke-title [^"]*"><h2>Тема<\/h2>/,
    );
    expect(html(<SpreadTitle fold={false} />)).toContain('data-fold="false"');
  });

  it("keeps its bar under the top menu, off paper", () => {
    expect(html(<SpreadBar />)).toMatch(/class="[^"]*sticky top-cover[^"]*print:hidden/);
  });
});

describe("the drawn marks", () => {
  it("keeps the frame of a block from a screen reader, clicks and paper, empty before the browser", () => {
    const out = html(<PenFrame seed={2} />);
    expect(out).toMatch(/^<div data-slot="pen-frame" aria-hidden="true" class="[^"]*"><\/div>$/);
    expect(out).toContain("pointer-events-none");
    expect(out).toContain("print:hidden");
  });

  /** Where a stroke starts and ends. */
  const ends = (path: string) => {
    const n = path.match(/-?[\d.]+/g)!.map(Number);
    return { from: { x: n[0]!, y: n[1]! }, to: { x: n.at(-2)!, y: n.at(-1)! } };
  };

  it("frames a block by four strokes that cross at the corners", () => {
    for (let s = 2; s <= 10; s++) {
      const [top, right, bottom, left] = penFrame(800, 600, s).map(ends);
      for (const x of [top!.from.x, bottom!.to.x]) expect(x).toBeLessThan(0);
      for (const x of [top!.to.x, bottom!.from.x]) expect(x).toBeGreaterThan(800);
      for (const y of [right!.from.y, left!.to.y]) expect(y).toBeLessThan(0);
      for (const y of [right!.to.y, left!.from.y]) expect(y).toBeGreaterThan(600);
      // A stroke wavers by a few px round its side.
      for (const x of [right!.from.x, right!.to.x])
        expect(Math.abs(x - 800)).toBeLessThanOrEqual(5);
      for (const y of [bottom!.from.y, bottom!.to.y])
        expect(Math.abs(y - 600)).toBeLessThanOrEqual(5);
    }
  });

  it("draws each block its own uneven strokes, the same each time", () => {
    expect(penFrame(800, 600, 2)).toEqual(penFrame(800, 600, 2));
    expect(penFrame(800, 600, 3)).not.toEqual(penFrame(800, 600, 2));
    const { from, to } = ends(penLine(300, 2));
    expect(from.x).toBeCloseTo(0, 0);
    expect(to.x).toBeCloseTo(300, 0);
    for (const y of [from.y, to.y]) expect(Math.abs(y - 3.5)).toBeLessThanOrEqual(3.5);
  });

  it("draws a tick, with a name only when it says something", () => {
    expect(html(<Tick label="Выучено" />)).toContain('role="img" aria-label="Выучено"');
    expect(html(<Tick />)).toContain('aria-hidden="true"');
  });

  it("draws an empty box, and a tick in a checked one", () => {
    const empty = html(<TickBox checked={false} />);
    const full = html(<TickBox checked />);
    expect(empty).toContain('data-checked="false"');
    expect(empty.match(/<path/g)).toHaveLength(1);
    expect(full.match(/<path/g)).toHaveLength(2);
  });

  it("strikes a wrong answer and numbers a correction", () => {
    expect(html(<Struck>havo</Struck>)).toMatch(/<del[^>]*>havo<svg/);
    expect(html(<FixNumber>1</FixNumber>)).toMatch(/<sup[^>]*text-destructive[^>]*>1<\/sup>/);
  });

  it("crosses a mistake out with the pen, on a copy of its text for the line", () => {
    const out = html(<PenStrike>havo</PenStrike>);
    expect(out).toMatch(/^<del [^>]*data-text="havo"[^>]*>havo<\/del>$/);
    expect(out).toContain("pen-strike");
  });

  it("draws one line over tiles, on a copy that a screen reader skips", () => {
    const out = html(
      <PenRows className="gap-2">
        <b>havo</b>
      </PenRows>,
    );
    expect(out).toMatch(
      /^<del [^>]*gap-2[^>]*><b>havo<\/b><span aria-hidden="true" [^>]*animate-strike[^>]*><b>havo<\/b><\/span><\/del>$/,
    );
  });

  it("keeps the cells of an answer in their one row", () => {
    const out = html(
      <PenRows cells>
        <b>a</b>
      </PenRows>,
    );
    expect(out).not.toContain("flex-wrap");
  });

  it("writes the right answer in blue, and a screen reader skips it", () => {
    const out = html(<PenWrite>voda</PenWrite>);
    expect(out).toMatch(/^<span [^>]*aria-hidden="true"[^>]*>voda<\/span>$/);
    expect(out).toContain("text-primary");
  });
});

describe("CellRow", () => {
  it("holds square cells of at most 48 px in one row that never wraps", () => {
    const out = html(
      <CellRow role="group">
        <Cell marked>lj</Cell>
        <Cell aria-hidden="true" />
      </CellRow>,
    );
    expect(out).toContain('role="group"');
    expect(out).not.toContain("flex-wrap");
    expect(out.match(/aspect-square max-w-12 min-w-0 flex-1/g)).toHaveLength(2);
    expect(out.match(/bg-marker/g)).toHaveLength(1);
    expect(out).toContain(">lj</span>");
  });
});

describe("CircledButton", () => {
  it("is a button that says whether it is chosen, with a circle round it", () => {
    const out = html(<CircledButton aria-pressed>sam</CircledButton>);
    expect(out).toContain('aria-pressed="true"');
    expect(out).toContain('data-mark="none"');
    expect(out).toContain(">sam</span><svg");
    expect(out).not.toContain("line-through");
  });

  it("strikes a wrong answer through, in red", () => {
    const out = html(<CircledButton mark="wrong">si</CircledButton>);
    expect(out).toContain("line-through");
    expect(out).toContain("text-destructive");
  });
});

describe("LetterCells", () => {
  const out = html(
    <LetterCells
      length={5}
      value="cas"
      wrong={[1]}
      label="Слово, 5 букв"
      onChange={() => undefined}
    />,
  );

  it("shows a cell for each letter of the word, with one field over them all", () => {
    expect(out.match(/<span aria-hidden="true"/g)).toHaveLength(5);
    expect(out.match(/<input/g)).toHaveLength(1);
    expect(out).toContain('aria-label="Слово, 5 букв"');
    expect(out).toContain('maxLength="5"');
  });

  it("marks a wrong letter", () => {
    expect(out.match(/data-wrong="true"[^>]*>a<\/span>/g)).toHaveLength(1);
  });
});

describe("UnderlineTabs", () => {
  it("presses the current tab, draws a line under it and ticks a done one", () => {
    const out = html(
      <UnderlineTabs
        label="Задания"
        tabs={[
          { id: "a", name: "Прочитать", done: true },
          { id: "b", name: "Послушать" },
        ]}
        value="b"
        onChange={() => undefined}
      />,
    );
    expect(out).toContain('role="group" aria-label="Задания"');
    const [first, second] = out.match(/<button.*?<\/button>/g)!;
    expect(first).toContain('aria-pressed="false"');
    expect(first).toContain('aria-label="Сделано"');
    expect(first).not.toContain('data-slot="wave"');
    expect(second).toContain('aria-pressed="true"');
    expect(second).toContain('data-slot="wave"');
  });
});

describe("ShareBar", () => {
  const parts = [
    { key: "a", share: 1, label: "а", className: "bg-chart-1" },
    { key: "b", share: 2, label: "б", className: "bg-chart-2" },
  ];

  it("draws each part in its own colour, or all in one with gaps", () => {
    expect(html(<ShareBar parts={parts} />)).toContain("bg-chart-2");
    const one = html(<ShareBar tone="one" parts={parts} />);
    expect(one).not.toContain("bg-chart");
    expect(one.match(/class="bg-primary"/g)).toHaveLength(2);
    expect(one).toContain("gap-0.5");
  });
});

/** A line on the fake page: the part of an SVG path that the pen uses. */
interface FakeLine {
  d: string;
  setAttribute: (name: string, value: string) => void;
  remove: () => void;
  classList: { add: (...names: string[]) => void };
}

// Tests in Node have no page: this one takes the lines of the pen and starts at (100, 40).
const fakeSheet = () => {
  const children: FakeLine[] = [];
  const line = (): FakeLine => ({
    d: "",
    setAttribute(_name, value) {
      this.d = value;
    },
    remove() {
      children.splice(children.indexOf(this), 1);
    },
    classList: { add: vi.fn() },
  });
  return {
    children,
    ownerDocument: { createElementNS: line },
    append: (child: FakeLine) => children.push(child),
    getBoundingClientRect: () => ({ left: 100, top: 40 }),
    setPointerCapture: vi.fn(),
  };
};

/** The parts of the pen as they are now, and a pointer on them. */
const penParts = (
  tree: ReactElement<Record<string, unknown>>[],
  sheet: ReturnType<typeof fakeSheet>,
) => {
  const named = (...names: string[]) =>
    tree.find((part) => names.includes(part.props["aria-label"] as string))?.props;
  const pen = named("Взять ручку", "Положить ручку")!;
  const ink = tree.find((part) => part.props["data-slot"] === "ink")!.props;
  const press = (part: Record<string, unknown>) => (part.onClick as () => void)();
  const pointer = (handler: string, x: number, y: number, button = 0) =>
    (ink[handler] as (event: object) => void)({
      button,
      pointerId: 1,
      clientX: x,
      clientY: y,
      currentTarget: sheet,
      nativeEvent: { clientX: x, clientY: y },
    });
  (ink.ref as { current: unknown }).current = sheet;
  return {
    pen,
    shadow: elements(pen.children as ReactNode)[0]!.props.shadow,
    eraser: named("Стереть рисунок"),
    ink,
    press,
    pointer,
  };
};

// The pen holds state, so a probe renders it, acts on the elements it returns and renders it again.
const probePen = (
  sheet: ReturnType<typeof fakeSheet>,
  ...steps: ((parts: ReturnType<typeof penParts>) => void)[]
) => {
  let done = 0;
  function Probe() {
    const [step, setStep] = useState(0);
    const tree = elements(Pen({ children: "урок" }));
    if (step < steps.length) {
      steps[step]!(penParts(tree, sheet));
      done += 1;
      setStep(step + 1);
    }
    return null;
  }
  html(<Probe />);
  expect(done).toBe(steps.length);
};

// A drag and the Esc key on a real page are not tested here: the steps call the handlers.
describe("Pen", () => {
  it("lies by the page with no eraser, and leaves the page to its links", () => {
    const out = html(<Pen>урок</Pen>);
    expect(out).toContain("урок");
    expect(out).toContain('aria-label="Взять ручку" aria-pressed="false"');
    expect(out).not.toContain("Стереть рисунок");
    expect(out.match(/<svg[^>]*data-slot="ink"[^>]*>/)![0]).toContain("pointer-events-none");
  });

  it("is taken, draws, and is put back by a press on its shadow while the drawing stays", () => {
    const sheet = fakeSheet();
    probePen(
      sheet,
      ({ pen, shadow, press }) => {
        expect(shadow).toBe(false);
        press(pen);
      },
      ({ pen, shadow, ink, pointer }) => {
        expect(pen["aria-label"]).toBe("Положить ручку");
        expect(pen["aria-pressed"]).toBe(true);
        expect(shadow).toBe(true);
        expect(ink.className).toContain("cursor-pen");
        expect(ink.className).not.toContain("pointer-events-none");
        pointer("onPointerDown", 110, 60);
        pointer("onPointerMove", 130, 60);
        pointer("onPointerUp", 130, 60);
        // The pointer is up: its moves draw no more.
        pointer("onPointerMove", 150, 90);
      },
      ({ pen, press }) => {
        expect(sheet.children.map((line) => line.d)).toEqual(["M10.0 20.0L30.0 20.0"]);
        press(pen);
      },
      ({ pen, shadow, eraser, ink, pointer }) => {
        expect(pen["aria-label"]).toBe("Взять ручку");
        expect(shadow).toBe(false);
        expect(ink.className).toContain("pointer-events-none");
        expect(eraser).toBeDefined();
        pointer("onPointerDown", 110, 60);
        expect(sheet.children).toHaveLength(1);
      },
    );
  });

  it("draws nothing before it is taken, and nothing by the right button", () => {
    const sheet = fakeSheet();
    probePen(
      sheet,
      ({ pen, press, pointer }) => {
        pointer("onPointerDown", 110, 60);
        press(pen);
      },
      ({ pointer }) => pointer("onPointerDown", 110, 60, 2),
      ({ eraser }) => {
        expect(sheet.children).toHaveLength(0);
        expect(eraser).toBeUndefined();
      },
    );
  });

  it("takes back the line that the browser takes away to scroll", () => {
    const sheet = fakeSheet();
    probePen(
      sheet,
      ({ pen, press }) => press(pen),
      ({ pointer }) => pointer("onPointerDown", 110, 60),
      ({ eraser, pointer }) => {
        expect(eraser).toBeDefined();
        pointer("onPointerCancel", 110, 60);
      },
      ({ eraser }) => {
        expect(sheet.children).toHaveLength(0);
        expect(eraser).toBeUndefined();
      },
    );
  });

  it("erases all the lines by one press on the eraser, and moves the focus to the pen", () => {
    vi.useFakeTimers();
    onTestFinished(() => void vi.useRealTimers());
    const sheet = fakeSheet();
    const focus = vi.fn();
    probePen(
      sheet,
      ({ pen, press }) => press(pen),
      ({ pointer }) => {
        pointer("onPointerDown", 110, 60);
        pointer("onPointerUp", 110, 60);
        pointer("onPointerDown", 120, 70);
        pointer("onPointerUp", 120, 70);
      },
      ({ pen, eraser, press }) => {
        expect(sheet.children).toHaveLength(2);
        (pen.ref as { current: unknown }).current = { focus };
        press(eraser!);
      },
      ({ eraser }) => expect(eraser).toBeUndefined(),
    );
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    // The lines fade first.
    expect(sheet.children).toHaveLength(2);
    vi.advanceTimersByTime(260);
    expect(sheet.children).toHaveLength(0);
  });

  it("goes back by Esc, unless the Esc has closed a window or a list", () => {
    expect(putsPenBack({ key: "Escape", defaultPrevented: false })).toBe(true);
    expect(putsPenBack({ key: "Escape", defaultPrevented: true })).toBe(false);
    expect(putsPenBack({ key: "Enter", defaultPrevented: false })).toBe(false);
  });

  it("draws one point as a dot and rounds a line between its points", () => {
    expect(inkPath([[1, 2]])).toBe("M1.0 2.0l.1 0");
    expect(
      inkPath([
        [0, 0],
        [10, 0],
        [10, 10],
      ]),
    ).toBe("M0.0 0.0Q10.0 0.0 10.0 5.0L10.0 10.0");
  });
});

describe("NotebookCover", () => {
  it("is a button «Открыть тетрадь» with the name of the product and the three labels", () => {
    const out = html(<NotebookCover onOpen={() => undefined} />);
    expect(out).toContain("<button");
    expect(out).toContain('aria-label="Открыть тетрадь"');
    for (const word of [PRODUCT_NAME, "Конспекты", "Уроки", "Тренажёр"])
      expect(out).toContain(word);
    expect(out).not.toContain("animate-turn-cover");
  });
});

describe("EntrySheet", () => {
  const sheet = (props: Partial<Parameters<typeof EntrySheet>[0]> = {}) =>
    html(
      <MemoryRouter>
        <EntrySheet title="Вход" action="Войти" onSubmit={() => undefined} {...props}>
          <EntryField id="email" label="Почта" />
        </EntrySheet>
      </MemoryRouter>,
    );

  it("shows the title, the fields and one button that sends the form", () => {
    const out = sheet();
    expect(out).toContain("<h1");
    expect(out).toContain(">Вход</h1>");
    expect(out).toContain('for="email"');
    expect(out.match(/type="submit"/g)).toHaveLength(1);
    expect(out).toContain(">Войти</button>");
    expect(out).not.toContain('role="alert"');
    expect(out).not.toContain("inert");
  });

  it("has no step bar unless a step is given", () => {
    expect(sheet()).not.toContain("Шаг ");
  });

  it("shows the step as «n из N», with «Назад» only when there is a way back", () => {
    const first = sheet({ step: { n: 1, of: 4 } });
    expect(first).toContain('aria-label="Шаг 1 из 4"');
    expect(first).toContain("1 из 4");
    expect(first).not.toContain("Назад");
    const second = sheet({ step: { n: 2, of: 4, onBack: () => undefined } });
    expect(second).toContain('aria-label="Шаг 2 из 4"');
    expect(second).toContain(">Назад</button>");
  });

  it("holds the doodles of the sheet", () => {
    expect(sheet({ doodles: <i>каракули</i> })).toContain("<i>каракули</i>");
  });

  it("has no form and no button on a sheet that only waits", () => {
    const out = html(
      <EntrySheet squared title="Готовим урок">
        <p>Урок.pdf</p>
      </EntrySheet>,
    );
    expect(out).toContain("sheet-squared");
    expect(out).toContain("<p>Урок.pdf</p>");
    expect(out).not.toContain("<form");
    expect(out).not.toContain('type="submit"');
  });

  it("says what is wrong with the form and with a field", () => {
    expect(sheet({ problem: "Нет связи" })).toContain("Нет связи");
    const out = html(<EntryField id="email" label="Почта" problem="Впишите почту" />);
    expect(out).toContain('aria-invalid="true"');
    expect(out).toContain('aria-describedby="email-problem"');
    expect(out).toContain('id="email-problem"');
    expect(out).toContain("Впишите почту");
  });

  it("takes no focus under its cover", () => {
    expect(sheet({ cover: <NotebookCover onOpen={() => undefined} /> })).toContain("inert");
  });
});

describe("Questions", () => {
  const items = [
    { question: "Первый?", answer: "Да." },
    { question: "Второй?", answer: "Нет." },
  ];

  it("holds each answer under its question, closed, so it opens without a script", () => {
    const page = html(<Questions items={items} />);
    expect(page.match(/<details /g)).toHaveLength(2);
    expect(page).not.toContain("open=");
    expect(page).toMatch(/<summary [^>]*>.*Первый\?.*<\/summary>.*Да\..*Второй\?.*Нет\./);
  });
});

describe("Slider", () => {
  const props = { label: "Классы", value: 4, valueText: "4 класса", min: 1, max: 20 };

  it("is a range field named by its label, which says its value in words", () => {
    const out = html(<Slider {...props} onValueChange={() => undefined} />);
    const id = out.match(/<label for="([^"]+)"[^>]*>Классы<\/label>/)![1];
    const input = out.match(/<input [^>]*>/)![0];
    expect(input).toContain(`id="${id}"`);
    expect(input).toContain('type="range"');
    expect(input).toContain('aria-valuetext="4 класса"');
    expect(input).toContain('value="4"');
  });

  it("gives the moved value as a number", () => {
    const onValueChange = vi.fn();
    let tree: ReactElement<Record<string, unknown>>[] = [];
    // Slider asks React for an id, so the test calls it inside a component.
    function Probe() {
      tree = elements(Slider({ ...props, onValueChange }));
      return null;
    }
    html(<Probe />);
    const input = tree.find((e) => e.type === "input")!.props as {
      onChange: (event: { target: { value: string } }) => void;
    };
    input.onChange({ target: { value: "7" } });
    expect(onValueChange).toHaveBeenCalledWith(7);
  });
});

describe("Progress", () => {
  it("is a strip on a track, or a plain bar in the tone asked for", () => {
    const strip = html(<Progress value={40} />);
    expect(strip).toContain("bg-grid");
    expect(strip).toContain("bg-action");
    const bar = html(<Progress variant="bar" tone="primary" value={40} />);
    expect(bar).not.toContain("bg-grid");
    expect(bar).toContain("bg-primary");
    expect(bar).toContain("translateX(-60%)");
  });
});
