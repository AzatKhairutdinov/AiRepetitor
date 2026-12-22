import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MyDataPage } from "./MyData.tsx";

const draw = (account: Parameters<typeof MyDataPage>[0]["account"]) =>
  renderToStaticMarkup(<MyDataPage account={account} />);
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
      "Номер телефона",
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
  });
});
