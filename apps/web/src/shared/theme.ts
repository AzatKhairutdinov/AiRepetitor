import { useSyncExternalStore } from "react";

type Theme = "light" | "dark";
// The head script of index.html reads the same key and device setting before the first paint.
const KEY = "airepetitor.theme";
const DARK = "(prefers-color-scheme: dark)";

function readChoice(): Theme | null {
  try {
    const stored = localStorage.getItem(KEY);
    return stored === "light" || stored === "dark" ? stored : null;
  } catch {
    return null; // Storage blocked by the browser.
  }
}

/** The Learner's choice; null while there is none, so the theme follows the device. */
let choice: Theme | null | undefined;
const listeners = new Set<() => void>();

function currentTheme(): Theme {
  if (choice === undefined) choice = readChoice();
  if (choice) return choice;
  return typeof matchMedia === "function" && matchMedia(DARK).matches ? "dark" : "light";
}

/** Marks the page root with the theme, which tokens.css draws, and tells the views that show it. */
function apply() {
  document.documentElement.dataset.theme = currentTheme();
  for (const listener of listeners) listener();
}

function switchTheme() {
  choice = currentTheme() === "dark" ? "light" : "dark";
  try {
    localStorage.setItem(KEY, choice);
  } catch {
    // Not remembered, but kept until the page closes.
  }
  apply();
}

/** Keeps the page in step with a press in another tab, and with the device while there is no choice. */
export function startTheme() {
  addEventListener("storage", (event) => {
    // No key: another tab cleared the whole storage.
    if (event.key !== KEY && event.key !== null) return;
    choice = readChoice();
    apply();
  });
  matchMedia(DARK).addEventListener("change", apply);
  apply();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The theme on the screen, and the switch to the other one, which this browser remembers. */
export function useTheme(): [Theme, () => void] {
  const theme = useSyncExternalStore(subscribe, currentTheme, currentTheme);
  return [theme, switchTheme];
}
