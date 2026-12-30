import { describe, expect, it } from "vitest";
import {
  clearPassword,
  type DraftStores,
  loadDraft,
  PASSWORD_LIFETIME_MS,
  saveEmail,
  saveName,
  savePassword,
} from "./signInDraft.ts";

/** A store in memory, with the same calls as the browser's. */
function memoryStore() {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}

const blocked = {
  getItem: () => {
    throw new Error("blocked");
  },
  setItem: () => {
    throw new Error("blocked");
  },
  removeItem: () => {
    throw new Error("blocked");
  },
};

const typed = "Zx9-kq41";
const retyped = "Mv2-ht58";

const fresh = () => ({ email: memoryStore(), password: memoryStore() });

describe("sign-in draft", () => {
  it("is empty when nothing was typed", () => {
    expect(loadDraft(fresh(), 0)).toEqual({ name: "", email: "", password: "" });
  });

  it("gives back the email and the password that were saved", () => {
    const stores = fresh();
    saveEmail("a@b.c", stores);
    savePassword(typed, stores, 1000);
    expect(loadDraft(stores, 2000)).toEqual({ name: "", email: "a@b.c", password: typed });
  });

  it("gives back the name, and not once it is cleared", () => {
    const stores = fresh();
    saveName("Аня", stores);
    expect(loadDraft(stores, 0).name).toBe("Аня");
    saveName("", stores);
    expect(loadDraft(stores, 0).name).toBe("");
    expect(stores.email.items.size).toBe(0);
  });

  it("keeps the email in the long store and the password in the tab store", () => {
    const stores = fresh();
    saveEmail("a@b.c", stores);
    savePassword(typed, stores, 0);
    expect(stores.email.items.size).toBe(1);
    expect(stores.password.items.size).toBe(1);
    expect([...stores.email.items.values()].join()).not.toContain(typed);
  });

  it("keeps the password for 30 minutes after the last change", () => {
    const stores = fresh();
    savePassword(typed, stores, 0);
    savePassword(retyped, stores, 10 * 60 * 1000);
    expect(loadDraft(stores, 10 * 60 * 1000 + PASSWORD_LIFETIME_MS).password).toBe(retyped);
  });

  it("erases a password older than 30 minutes", () => {
    const stores = fresh();
    savePassword(typed, stores, 0);
    expect(loadDraft(stores, PASSWORD_LIFETIME_MS + 1).password).toBe("");
    expect(stores.password.items.size).toBe(0);
  });

  it("erases a saved value it cannot read", () => {
    const stores = fresh();
    stores.password.setItem("airepetitor.signIn.password", "not json");
    expect(loadDraft(stores, 0).password).toBe("");
    expect(stores.password.items.size).toBe(0);
  });

  it("does not bring back a cleared field", () => {
    const stores = fresh();
    saveEmail("a@b.c", stores);
    savePassword(typed, stores, 0);
    saveEmail("", stores);
    savePassword("", stores, 1);
    expect(loadDraft(stores, 2)).toEqual({ name: "", email: "", password: "" });
    expect(stores.email.items.size).toBe(0);
    expect(stores.password.items.size).toBe(0);
  });

  it("erases only the password after a sign-in", () => {
    const stores = fresh();
    saveEmail("a@b.c", stores);
    savePassword(typed, stores, 0);
    clearPassword(stores);
    expect(loadDraft(stores, 1)).toEqual({ name: "", email: "a@b.c", password: "" });
  });

  it("works when the browser blocks storage", () => {
    const stores: DraftStores = { email: blocked, password: blocked };
    expect(() => {
      saveEmail("a@b.c", stores);
      savePassword(typed, stores, 0);
      clearPassword(stores);
    }).not.toThrow();
    expect(loadDraft(stores, 0)).toEqual({ name: "", email: "", password: "" });
    expect(loadDraft({}, 0)).toEqual({ name: "", email: "", password: "" });
  });
});
