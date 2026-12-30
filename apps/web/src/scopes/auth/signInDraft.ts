/** What the Student typed on the sign-in screen, kept so a hidden or reloaded page gets it back. */
import type { EntryRole } from "./entry.ts";

const NAME_KEY = "airepetitor.signIn.name";
const EMAIL_KEY = "airepetitor.signIn.email";
const PASSWORD_KEY = "airepetitor.signIn.password";
const ROLE_KEY = "airepetitor.signIn.role";

/** How long a typed password stays after the last change to the field. */
export const PASSWORD_LIFETIME_MS = 30 * 60 * 1000;

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Where the draft lives: the role, the name and the email survive a closed window, the password only its tab. */
export interface DraftStores {
  email: Store;
  password: Store;
}

export interface Draft {
  role?: EntryRole;
  name: string;
  email: string;
  password: string;
}

/** The browser's stores. A store the browser blocks throws, so each is read on use. */
function browserStores(): Partial<DraftStores> {
  const stores: Partial<DraftStores> = {};
  try {
    stores.email = localStorage;
  } catch {
    // Blocked: the name and the email are not kept.
  }
  try {
    stores.password = sessionStorage;
  } catch {
    // Blocked: the password is not kept.
  }
  return stores;
}

/** Runs a storage call; a blocked or full store only means the draft is not kept. */
function attempt<T>(call: () => T): T | undefined {
  try {
    return call();
  } catch {
    return undefined;
  }
}

function readPassword(store: Store, now: number): string {
  const raw = attempt(() => store.getItem(PASSWORD_KEY));
  if (!raw) return "";
  try {
    const saved: unknown = JSON.parse(raw);
    if (
      typeof saved === "object" &&
      saved !== null &&
      "value" in saved &&
      "savedAt" in saved &&
      typeof saved.value === "string" &&
      typeof saved.savedAt === "number" &&
      now - saved.savedAt <= PASSWORD_LIFETIME_MS
    )
      return saved.value;
  } catch {
    // Not our format: treated as expired.
  }
  attempt(() => store.removeItem(PASSWORD_KEY));
  return "";
}

/** The saved draft. A password older than its lifetime is erased and comes back empty. */
export function loadDraft(stores: Partial<DraftStores> = browserStores(), now = Date.now()): Draft {
  const kept = (key: string) => (stores.email && attempt(() => stores.email?.getItem(key))) || "";
  const role = kept(ROLE_KEY);
  return {
    ...((role === "tutor" || role === "learner") && { role }),
    name: kept(NAME_KEY),
    email: kept(EMAIL_KEY),
    password: stores.password ? readPassword(stores.password, now) : "",
  };
}

/** Keeps a field that survives a closed window. An empty one erases it, so a cleared field does not come back. */
function keep(key: string, value: string, store: Store | undefined) {
  if (!store) return;
  attempt(() => (value ? store.setItem(key, value) : store.removeItem(key)));
}

export const saveRole = (role: EntryRole | "", stores: Partial<DraftStores> = browserStores()) =>
  keep(ROLE_KEY, role, stores.email);

export const saveName = (name: string, stores: Partial<DraftStores> = browserStores()) =>
  keep(NAME_KEY, name, stores.email);

export const saveEmail = (email: string, stores: Partial<DraftStores> = browserStores()) =>
  keep(EMAIL_KEY, email, stores.email);

/** Keeps the password with the time of this change. An empty field erases it. */
export function savePassword(
  password: string,
  stores: Partial<DraftStores> = browserStores(),
  now = Date.now(),
) {
  if (!password) return clearPassword(stores);
  const store = stores.password;
  if (!store) return;
  attempt(() => store.setItem(PASSWORD_KEY, JSON.stringify({ value: password, savedAt: now })));
}

/** Erases the saved password: after a sign-in or sign-up, and when a session exists. */
export function clearPassword(stores: Partial<DraftStores> = browserStores()) {
  const store = stores.password;
  if (!store) return;
  attempt(() => store.removeItem(PASSWORD_KEY));
}
