import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { Dialog } from "@/components/ui/dialog.tsx";
import type { Profile } from "../../../../../libs/contract/src/client/api.schemas.ts";
import type { DownloadButton } from "../lifecycle/index.ts";
import { RemovalText } from "./RemovalMessage.tsx";

// The button has its own tests. Here it only lists the notebooks that the message gives it.
vi.mock("../lifecycle/index.ts", () => ({
  DownloadButton: ({ target }: ComponentProps<typeof DownloadButton>) =>
    target.part === "notebook" && (
      <ul>
        {target.notebooks.map((n) => (
          <li key={n.id}>{`${n.id} ${n.language} ${n.name}`}</li>
        ))}
      </ul>
    ),
}));

// The window draws in a portal, which a static render skips, so the test draws its text alone.
const draw = (askEmail: boolean, profiles: Profile[] = []) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <Dialog open>
        <RemovalText askEmail={askEmail} profiles={profiles} onClose={() => undefined} />
      </Dialog>
    </MemoryRouter>,
  );

const own: Profile = {
  id: "p1",
  language: "es",
  name: "Испанский",
  createdAt: "2026-01-01T08:00:00Z",
};
const left: Profile = {
  ...own,
  id: "p2",
  readOnly: true,
  formerClass: "Испанский B1",
  removalMessageDue: true,
};
const offered = (out: string) => [...out.matchAll(/<li>(.*?)<\/li>/g)].map((m) => m[1]);

describe("RemovalText", () => {
  it("says that the person left the class and keeps the lessons", () => {
    const out = draw(false);
    expect(out).toContain("Вы больше не в классе.");
    expect(out).toContain("Уроки остались у вас, теперь это ваша личная тетрадь.");
    expect(out).toContain(">Понятно</button>");
    expect(out).not.toContain("почту");
  });

  it("asks an account with no e-mail to add one, and lets it put that off", () => {
    const out = draw(true);
    expect(out).toContain("Добавьте почту в «Мои данные»");
    expect(out).toContain(">Позже</button>");
    expect(out).toMatch(/<a[^>]*href="\/account"[^>]*>Добавить почту<\/a>/);
  });

  it("gives the download the notebook that came from the class, and no other", () => {
    expect(offered(draw(false, [own, left]))).toEqual([
      "p2 es Испанский · из класса «Испанский B1»",
    ]);
  });

  it("gives the download both notebooks after two classes with no read between", () => {
    const first: Profile = { ...own, removalMessageDue: true };
    expect(offered(draw(true, [first, left]))).toEqual([
      "p1 es Испанский",
      "p2 es Испанский · из класса «Испанский B1»",
    ]);
  });

  // With no base reset, a browser underlines a link and adds its padding to its height.
  it("draws «Добавить почту», a link, as a button", () => {
    const classes = /<a[^>]*class="([^"]*)"/.exec(draw(true))?.[1]?.split(" ");
    expect(classes).toEqual(expect.arrayContaining(["box-border", "no-underline"]));
  });
});
