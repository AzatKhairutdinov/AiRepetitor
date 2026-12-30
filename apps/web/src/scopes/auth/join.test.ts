import { describe, expect, it } from "vitest";
import { checkNewAccount, sendByLink } from "./join.ts";

const typed = "Zx9-kq41";
const rules = "Логин – от 3 до 30 латинских букв, цифр, точек или знаков «_».";

describe("checkNewAccount", () => {
  it.each(["abc", "Anna.P_2", "a".repeat(30)])("lets the login %s go", (login) => {
    expect(checkNewAccount(login, typed)).toBeNull();
  });

  it.each(["ab", "a".repeat(31), "аня1", "anna petrova", "anna@mail"])(
    "says the rules of a login for «%s»",
    (login) => {
      expect(checkNewAccount(login, typed)).toEqual({ field: "login", text: rules });
    },
  );

  it.each([
    ["", "Придумайте пароль"],
    ["kq41", "Пароль короче 8 символов. Впишите пароль длиннее."],
    ["1".repeat(129), "Пароль длиннее 128 символов. Впишите пароль короче."],
  ])("names what the password %j lacks", (password, text) => {
    expect(checkNewAccount("anna", password)).toEqual({ field: "password", text });
  });

  it("asks for a login first", () => {
    expect(checkNewAccount("", "")).toEqual({ field: "login", text: "Придумайте логин" });
  });
});

describe("sendByLink", () => {
  const answer = (status: number, message?: string) => () =>
    Promise.resolve({ status, data: { message } });

  it.each([
    [201, undefined, null],
    [409, "Этот логин занят.", { field: "login", text: "Этот логин занят." }],
    [403, "Пароль не меняется.", { text: "Пароль не меняется.", stale: true }],
    [404, "Ссылка не работает.", { text: "Ссылка не работает.", stale: true }],
    [500, "boom", { text: "Ошибка на сервере. Нажмите «Войти в класс» ещё раз." }],
  ])("reads the answer %s", async (status, message, problem) => {
    expect(await sendByLink(answer(status, message), "Войти в класс")).toEqual(problem);
  });

  it("names the button to press when the server cannot be reached", async () => {
    const offline = () => Promise.reject(new TypeError("offline"));
    expect(await sendByLink(offline, "Войти в класс")).toEqual({
      text: "Нет связи с сервером. Нажмите «Войти в класс» ещё раз.",
    });
  });
});
