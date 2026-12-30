import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import type { ClassNotebook } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { MyDataPage } from "./MyData.tsx";

const draw = (
  account: Parameters<typeof MyDataPage>[0]["account"],
  props: Partial<Parameters<typeof MyDataPage>[0]> = {},
) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <MyDataPage account={account} {...props} />
    </MemoryRouter>,
  );
const input = (out: string, name: string) =>
  out.match(new RegExp(`<input[^>]*name="${name}"[^>]*>`))![0];

describe("MyDataPage", () => {
  const account = {
    email: "anna@example.com",
    firstName: "Анна",
    lastName: "Петрова",
    phone: "+7 900 000",
    country: "Россия",
  };

  it("shows the parts of the page in their order, with «Изменить пароль» closed", () => {
    const out = draw(account);
    const order = [
      "Мои данные",
      "Имя",
      "Фамилия",
      "Почта",
      "Телефон, если хотите",
      "Страна",
      "Родной язык",
      "Изменить пароль",
    ].map((t) => out.indexOf(`>${t}<`));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order[0]).toBeGreaterThan(0);
    expect(out).not.toContain('type="password"');
  });

  it("fills the four fields with the saved values, each with its limit", () => {
    const out = draw(account);
    for (const [name, value, limit] of [
      ["firstName", account.firstName, 100],
      ["lastName", account.lastName, 100],
      ["phone", account.phone, 32],
      ["country", account.country, 100],
    ]) {
      expect(input(out, `${name}`)).toContain(`value="${value}"`);
      expect(input(out, `${name}`)).toContain(`maxLength="${limit}"`);
      expect(input(out, `${name}`)).not.toContain("required");
    }
  });

  it("leaves a field that was never saved empty", () => {
    const out = draw({ email: account.email, firstName: null });
    for (const name of ["firstName", "lastName", "phone", "country"])
      expect(input(out, name)).toContain('value=""');
  });

  it("shows the email as text, with no field to change it", () => {
    const out = draw(account);
    expect(out).toMatch(/<p[^>]*>anna@example\.com<\/p>/);
    expect(out).not.toContain('value="anna@example.com"');
    expect(out).not.toContain("Добавить почту");
    expect(out).not.toContain("Мой класс");
  });

  it("shows the login of an account with no email, with a field to add one", () => {
    const out = draw({ login: "dmitry" });
    expect(out).toContain(">Логин<");
    expect(out).toMatch(/<p[^>]*>dmitry<\/p>/);
    expect(input(out, "email")).toContain('value=""');
    expect(out).toContain(">Добавить почту</button>");
  });

  const classes: ClassNotebook[] = [
    {
      id: "p9",
      language: "es",
      name: "Испанский",
      createdAt: "2026-03-01T08:00:00Z",
      classroomId: "c1",
      className: "Испанский A2",
      tutorName: "Анна",
    },
  ];

  it("shows a learner of a class the class, the Tutor and what the Tutor sees", () => {
    const out = draw({ login: "dmitry" }, { classes, classOnly: true });
    expect(out).toContain(">Мой класс<");
    expect(out).toContain("Испанский A2");
    expect(out.replaceAll("<!-- -->", "")).toContain("Преподаватель: Анна");
    expect(out).toContain(">Что видит преподаватель<");
    expect(out).toContain("Всё письмо преподаватель не увидит. Ошибки хранятся 60 дней.");
    for (const name of ["phone", "country"]) expect(out).not.toContain(`name="${name}"`);
    expect(out).not.toContain("Родной язык");
  });

  it("shows the fields of both to a person with own notebooks and a class", () => {
    const out = draw(account, { classes });
    expect(out).toContain(">Мой класс<");
    expect(input(out, "phone")).toContain(`value="${account.phone}"`);
    expect(out).toContain("Родной язык");
  });

  it("asks a Tutor «Вы и сами учите язык?»", () => {
    const out = draw(account, { learnerSide: "/languages" });
    expect(out).toContain("Вы и сами учите язык?");
  });
});
