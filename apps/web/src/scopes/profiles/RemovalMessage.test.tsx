import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { Dialog } from "@/components/ui/dialog.tsx";
import { RemovalText } from "./RemovalMessage.tsx";

// The window draws in a portal, which a static render skips, so the test draws its text alone.
const draw = (askEmail: boolean) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <Dialog open>
        <RemovalText askEmail={askEmail} onClose={() => undefined} />
      </Dialog>
    </MemoryRouter>,
  );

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

  // With no base reset, a browser underlines a link and adds its padding to its height.
  it("draws «Добавить почту», a link, as a button", () => {
    const classes = /<a[^>]*class="([^"]*)"/.exec(draw(true))?.[1]?.split(" ");
    expect(classes).toEqual(expect.arrayContaining(["box-border", "no-underline"]));
  });
});
