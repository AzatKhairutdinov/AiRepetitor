import { expect, it } from "vitest";
import { page } from "vitest/browser";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { MyDataPage } from "./MyData.tsx";

const ANNA = {
  email: "anna@example.com",
  firstName: "Анна",
  lastName: "Петрова",
  phone: "+7 900 000-00-00",
  country: "Россия",
};

const myData = (props: Partial<Parameters<typeof MyDataPage>[0]> = {}) =>
  show(<MyDataPage account={ANNA} {...props} />, {
    inShell: true,
    at: "/account",
    route: "/account",
    useAccount: () => ({ firstName: ANNA.firstName, email: ANNA.email }),
    seed: () => undefined,
  });

const openPassword = () => page.getByRole("button", { name: "Изменить пароль" }).click();

it("shows «Мои данные» with the saved fields", async () => {
  myData();
  await matchScreen("my-data");
});

it("offers only «Русский» as the native language", async () => {
  myData();
  await page.getByRole("combobox", { name: "Родной язык" }).click();
  await expect.element(page.getByRole("option", { name: "Русский" })).toBeVisible();
  expect(page.getByRole("option").elements()).toHaveLength(1);
});

it("shows a learner the login and how to get a new password, not the internal address", async () => {
  myData({
    account: { ...ANNA, email: "0b1c@login.invalid", username: "anna" },
    newPasswordFrom: "owner",
  });
  await expect.element(page.getByText("anna", { exact: true })).toBeVisible();
  await expect.element(page.getByText("новый пароль даст владелец приложения.")).toBeVisible();
  expect(document.body.textContent).not.toContain("login.invalid");
});

it("says that the current password is wrong", async () => {
  myData({ change: async () => ({ error: { code: "INVALID_PASSWORD" } }) });
  await openPassword();
  await page.getByLabelText("Текущий пароль").fill("0".repeat(10));
  await page.getByLabelText("Новый пароль").fill("1".repeat(10));
  await page.getByRole("button", { name: "Сохранить пароль" }).click();
  await expect.element(page.getByText("Неверный текущий пароль.")).toBeVisible();
  const notice = page.getByRole("alert").element();
  expect(notice.getBoundingClientRect().width).toBeLessThanOrEqual(
    notice.parentElement!.getBoundingClientRect().width,
  );
  await matchScreen("my-data-wrong-password");
});

it("fits a phone screen 360 px wide, with no sideways scroll", async () => {
  await page.viewport(360, 800);
  myData({ account: { ...ANNA, email: "anna.konstantinopolskaya@example.com" } });
  await openPassword();
  await expect.element(page.getByLabelText("Новый пароль")).toBeVisible();
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360);
  await matchScreen("my-data-phone", undefined, 360);
});
