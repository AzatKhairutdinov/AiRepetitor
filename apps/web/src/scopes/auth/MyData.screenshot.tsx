import {
  getProfileMaterialsListMaterialsQueryKey,
  getProfilesGetDictionaryQueryKey,
  getProfilesGetTextbookQueryKey,
} from "@airepetitor/contract/react-query";
import { expect, it } from "vitest";
import { page } from "vitest/browser";
import type { ClassNotebook } from "../../../../../libs/contract/src/client/api.schemas.ts";
import { DICTIONARY } from "../../screenshot/fixtures.ts";
import { matchScreen, show } from "../../screenshot/harness.tsx";
import { MyDataPage } from "./MyData.tsx";

const ANNA = {
  email: "anna@example.com",
  firstName: "Анна",
  lastName: "Петрова",
  phone: "+7 900 000-00-00",
  country: "Россия",
};
// A name of its own: the style check reads a string beside «class» as CSS classes.
const CLASS_NAME = "Английский A2";
const NOTEBOOK: ClassNotebook = {
  id: "p9",
  language: "en",
  name: "Английский",
  createdAt: "2026-03-01T08:00:00Z",
  classroomId: "c1",
  className: CLASS_NAME,
  tutorName: "Анна Смирнова",
};

const myData = (
  props: Partial<Parameters<typeof MyDataPage>[0]> = {},
  seed: Parameters<typeof show>[1]["seed"] = () => undefined,
) =>
  show(<MyDataPage account={ANNA} {...props} />, {
    inShell: true,
    at: "/account",
    route: "/account",
    useAccount: () => ({ firstName: ANNA.firstName, email: ANNA.email }),
    seed,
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

it("shows a learner of a class the login and how to get a new password", async () => {
  // The list of notebooks gives no e-mail for an account with only a login.
  myData(
    {
      account: { ...ANNA, email: undefined, login: "anna" },
      classes: [NOTEBOOK],
      classOnly: true,
      newPasswordFrom: "owner",
    },
    // The class notebook is still empty, so the page has no download button.
    (put) => {
      put(getProfilesGetDictionaryQueryKey(NOTEBOOK.id), { choices: [], topics: [] });
      put(getProfilesGetTextbookQueryKey(NOTEBOOK.id), { sections: [] });
      put(getProfileMaterialsListMaterialsQueryKey(NOTEBOOK.id), { items: [] });
    },
  );
  await expect.element(page.getByText("anna", { exact: true })).toBeVisible();
  await expect.element(page.getByText(/новый пароль даст владелец приложения\./)).toBeVisible();
  await matchScreen("my-data-learner");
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

it("shows «Скачать всё» for a notebook with words, on a phone 360 px wide", async () => {
  await page.viewport(360, 800);
  myData({ classes: [NOTEBOOK] }, (put) => {
    put(getProfilesGetDictionaryQueryKey(NOTEBOOK.id), DICTIONARY);
    put(getProfilesGetTextbookQueryKey(NOTEBOOK.id), { sections: [] });
    put(getProfileMaterialsListMaterialsQueryKey(NOTEBOOK.id), { items: [] });
  });
  await expect.element(page.getByRole("button", { name: "Скачать всё" })).toBeVisible();
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360);
  await matchScreen("my-data-download-phone", undefined, 360);
});
