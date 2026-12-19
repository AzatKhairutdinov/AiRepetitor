import { type ReactElement, type ReactNode, isValidElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { AppShell } from "./app-shell.tsx";
import { Banner } from "./banner.tsx";
import { CentredPage } from "./centred-page.tsx";
import { DataTable } from "./data-table.tsx";
import { DetailPage } from "./detail-page.tsx";
import { EmptyState } from "./empty-state.tsx";
import { ListPage } from "./list-page.tsx";
import { Loading } from "./loading.tsx";
import { PageHeader } from "./page-header.tsx";
import { NavigationMenuTrigger } from "../ui/navigation-menu.tsx";
import { Section } from "./section.tsx";
import { StatusBadge } from "./status-badge.tsx";

const html = renderToStaticMarkup;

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

describe("CentredPage", () => {
  it("shows the product name and its line above a card with the title and the content", () => {
    const out = html(<CentredPage title="Вход">форма</CentredPage>);
    expect(out).toContain("<main");
    expect(out).toContain("AI-репетитор");
    expect(out).toContain("Загружайте свои материалы по языку");
    expect(out).toMatch(/<h1[^>]*>Вход<\/h1>/);
    expect(out).toContain("форма");
    expect(out.indexOf("AI-репетитор")).toBeLessThan(out.indexOf('data-slot="card"'));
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
});

describe("AppShell", () => {
  const shell = (props: Parameters<typeof AppShell>[0]) =>
    html(
      <MemoryRouter>
        <AppShell {...props} />
      </MemoryRouter>,
    );

  it("shows the product name and the menu in a header above the content", () => {
    const out = shell({ profileId: "p1", team: true, children: <b>экран</b> });
    expect(out).toMatch(/<header[^>]*print:hidden/);
    expect(out).toContain("AI-репетитор");
    expect(out).toMatch(/<button[^>]*>Профиль/);
    expect(out).toMatch(/<button[^>]*>Команда/);
    expect(out).toContain("<b>экран</b>");
    expect(out.indexOf("</header>")).toBeLessThan(out.indexOf("<b>экран</b>"));
  });

  it("shows the account control at the right end of the header, after the menu", () => {
    const out = shell({ team: true, account: <b>Выйти</b>, children: "экран" });
    const header = out.slice(0, out.indexOf("</header>"));
    expect(header).toMatch(/<div class="[^"]*ml-auto[^"]*"><b>Выйти<\/b><\/div>/);
    expect(header.indexOf("<b>Выйти</b>")).toBeGreaterThan(header.indexOf("Команда"));
  });

  it("draws no account slot without a control", () => {
    expect(shell({ children: "экран" })).not.toContain("ml-auto");
  });

  it("puts the content in a container with margins and a maximum width", () => {
    const out = shell({ children: "экран" });
    expect(out).toMatch(/<div class="[^"]*max-w-5xl[^"]*px-6[^"]*">экран<\/div>/);
  });

  it("leads «Профиль» straight to the language choice outside a Profile", () => {
    const out = shell({ team: true, children: "экран" });
    expect(out).toMatch(/<a[^>]*href="\/"[^>]*>Профиль<\/a>/);
    expect(out).not.toMatch(/<button[^>]*>Профиль/);
  });

  it("leaves out «Команда» when the account may not open the Team screens", () => {
    expect(shell({ profileId: "p1", children: "экран" })).not.toContain("Команда");
  });

  // AppShell holds no state, so the test calls it and reads the elements it returns.
  const elements = (node: ReactNode, found: ReactElement<Record<string, unknown>>[] = []) => {
    if (Array.isArray(node)) node.forEach((child) => elements(child, found));
    else if (isValidElement<Record<string, unknown>>(node)) {
      found.push(node);
      elements(node.props.children as ReactNode, found);
    }
    return found;
  };
  const handlers = (
    match: (e: ReactElement<Record<string, unknown>>) => boolean,
    onTeamIntent: () => void,
  ) => {
    const tree = elements(AppShell({ team: true, onTeamIntent, children: "экран" }));
    return tree.find(match)?.props as { onPointerEnter: () => void; onFocus: () => void };
  };

  it.each([
    ["the Team menu", "/team", (e: ReactElement) => e.type === NavigationMenuTrigger],
    [
      "the link «Карта системы»",
      "/team/map",
      (e: ReactElement) => (e.props as { to?: string }).to === "/team/map",
    ],
  ])("reports the pointer and the focus on %s, so its page can load early", (_name, to, match) => {
    const onTeamIntent = vi.fn();
    const props = handlers(match, onTeamIntent);
    props.onPointerEnter();
    props.onFocus();
    expect(onTeamIntent.mock.calls).toEqual([[to], [to]]);
  });
});
