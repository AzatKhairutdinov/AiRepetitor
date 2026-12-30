import { describe, expect, it, vi } from "vitest";
import { addEmail, changePassword, saveMyData } from "./myData.ts";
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

describe("addEmail", () => {
  const saved = async () => "anna@example.com";

  it("adds the address, without spaces and in lower case", async () => {
    const change = vi.fn().mockResolvedValue({ error: null });
    expect(await addEmail(" Anna@Example.com ", change, saved)).toBe("added");
    expect(change).toHaveBeenCalledWith({ newEmail: "anna@example.com" });
  });

  it("sends nothing that is no address", async () => {
    const change = vi.fn();
    expect(await addEmail("  ", change, saved)).toBe("empty");
    expect(await addEmail("anna@example", change, saved)).toBe("form");
    expect(change).not.toHaveBeenCalled();
  });

  it("says that the address was not added when the account still has none", async () => {
    const change = async () => ({ error: null });
    expect(await addEmail("anna@example.com", change, async () => undefined)).toBe("taken");
  });

  it("says whether the server refused or the network failed", async () => {
    const answer = (change: Parameters<typeof addEmail>[1]) =>
      addEmail("anna@example.com", change, saved);
    expect(await answer(async () => ({ error: {} }))).toBe("server");
    expect(await answer(async () => ({ error: { code: "INVALID_EMAIL" } }))).toBe("form");
    expect(await answer(() => Promise.reject(new TypeError("offline")))).toBe("network");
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
