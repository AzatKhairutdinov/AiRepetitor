import { describe, expect, it, vi } from "vitest";
import { changePassword, saveMyData } from "./myData.ts";
import { PASSWORD_REASON } from "./reasons.ts";

const values = { firstName: " Анна ", lastName: "", phone: "+7 900 000 ", country: "Россия" };

describe("saveMyData", () => {
  it("saves every field without the spaces around it, an empty one too", async () => {
    const update = vi.fn().mockResolvedValue({ error: null });
    expect(await saveMyData(values, update)).toBe("saved");
    expect(update).toHaveBeenCalledWith({
      firstName: "Анна",
      lastName: "",
      phone: "+7 900 000",
      country: "Россия",
    });
  });

  it("says whether the server refused or the network failed", async () => {
    expect(await saveMyData(values, async () => ({ error: {} }))).toBe("server");
    expect(await saveMyData(values, () => Promise.reject(new TypeError("offline")))).toBe(
      "network",
    );
  });
});

describe("changePassword", () => {
  const passwords = { currentPassword: crypto.randomUUID(), newPassword: crypto.randomUUID() };
  const answer = (code: string) => changePassword(passwords, async () => ({ error: { code } }));

  it("changes the password and keeps the other devices signed in", async () => {
    const change = vi.fn().mockResolvedValue({ error: null });
    expect(await changePassword(passwords, change)).toBe("changed");
    expect(change).toHaveBeenCalledWith({ ...passwords, revokeOtherSessions: false });
  });

  it.each([
    ["INVALID_PASSWORD", "Неверный текущий пароль."],
    ["PASSWORD_TOO_SHORT", "Новый пароль должен быть не короче 8 символов."],
    ["PASSWORD_TOO_LONG", "Новый пароль должен быть не длиннее 128 символов."],
  ])("turns %s into its Russian error", async (code, text) => {
    const result = await answer(code);
    expect(result !== "changed" && PASSWORD_REASON[result]).toBe(text);
  });

  it("says whether the server failed or the network did", async () => {
    expect(await answer("SOMETHING_ELSE")).toBe("server");
    expect(await changePassword(passwords, () => Promise.reject(new TypeError("offline")))).toBe(
      "network",
    );
  });
});
