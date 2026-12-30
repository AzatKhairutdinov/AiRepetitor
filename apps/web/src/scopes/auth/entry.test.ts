import { describe, expect, it, vi } from "vitest";
import { checkEntry, type EntryClient, type EntryValues, sendEntry } from "./entry.ts";

const typed = "Zx9-kq41";
const tooShort = "kq41";
const filled: EntryValues = { name: " Аня ", email: " anna@example.com ", password: typed };

/** An auth client that answers every call the same way. */
function clientWith(error: { code?: string; status?: number } | null = null) {
  const answer = () => Promise.resolve({ error });
  return { signIn: vi.fn(answer), signUp: vi.fn(answer) } satisfies EntryClient;
}

describe("checkEntry", () => {
  it("lets a filled form go", () => {
    expect(checkEntry("signUp", filled)).toBeNull();
    expect(checkEntry("signIn", { ...filled, name: "" })).toBeNull();
  });

  it.each([
    [{ name: "  " }, "name", "Впишите имя"],
    [{ email: "" }, "email", "Впишите почту"],
    [{ email: "anna@example" }, "email", "Проверьте почту: нужен вид name@example.com"],
    [{ password: "" }, "password", "Впишите пароль"],
    [{ password: tooShort }, "password", "Пароль короче 8 символов. Впишите пароль длиннее."],
  ])("names the field to fix in a new account: %j", (wrong, field, text) => {
    expect(checkEntry("signUp", { ...filled, ...wrong })).toEqual({ field, text });
  });

  it("leaves a short password at sign-in to the server", () => {
    expect(checkEntry("signIn", { ...filled, password: tooShort })).toBeNull();
  });
});

describe("sendEntry", () => {
  it("sends «Имя» as the first name and the name of a new account", async () => {
    const client = clientWith();
    expect(await sendEntry("signUp", filled, client)).toBeNull();
    expect(client.signUp).toHaveBeenCalledWith({
      email: "anna@example.com",
      password: typed,
      name: "Аня",
      firstName: "Аня",
    });
    expect(client.signIn).not.toHaveBeenCalled();
  });

  it("sends only the email and the password to sign in", async () => {
    const client = clientWith();
    expect(await sendEntry("signIn", filled, client)).toBeNull();
    expect(client.signIn).toHaveBeenCalledWith({
      email: "anna@example.com",
      password: typed,
    });
    expect(client.signUp).not.toHaveBeenCalled();
  });

  it.each([
    [
      { code: "INVALID_EMAIL_OR_PASSWORD", status: 401 },
      { text: "Неверная почта или пароль. Проверьте их и нажмите «Войти» ещё раз." },
    ],
    [
      { code: "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL", status: 422 },
      { field: "email", text: "Эта почта уже занята. Нажмите «Уже есть аккаунт? Войти»." },
    ],
    [
      { code: "INVALID_EMAIL", status: 400 },
      { field: "email", text: "Проверьте почту: нужен вид name@example.com" },
    ],
    [
      { code: "PASSWORD_TOO_SHORT", status: 400 },
      { field: "password", text: "Пароль короче 8 символов. Впишите пароль длиннее." },
    ],
    [
      { code: "PASSWORD_TOO_LONG", status: 400 },
      { field: "password", text: "Пароль длиннее 128 символов. Впишите пароль короче." },
    ],
    [
      { status: 429 },
      { text: "Слишком много попыток. Подождите минуту и нажмите «Войти» ещё раз." },
    ],
    [{ status: 500 }, { text: "Ошибка на сервере. Нажмите «Войти» ещё раз." }],
  ])("tells the refusal %j in Russian, with one action", async (error, problem) => {
    expect(await sendEntry("signIn", filled, clientWith(error))).toEqual(problem);
  });

  it("names the button to press when the server cannot be reached", async () => {
    const offline = () => Promise.reject(new TypeError("offline"));
    const client = { signIn: offline, signUp: offline };
    expect(await sendEntry("signUp", filled, client)).toEqual({
      text: "Нет связи с сервером. Нажмите «Создать аккаунт» ещё раз.",
    });
  });
});
