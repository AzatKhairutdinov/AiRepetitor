import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const KEY = "airepetitor.theme";

// The browser around the store: its storage, its device setting, its events and the page root.
const stored = new Map<string, string>();
const root: { theme?: string } = {};
let deviceIsDark = false;
let onDevice: () => void;
let onStorage: (event: { key: string | null }) => void;

beforeEach(() => {
  // The store keeps the choice for the life of the page, so each test loads a new one.
  vi.resetModules();
  stored.clear();
  delete root.theme;
  deviceIsDark = false;
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
  });
  vi.stubGlobal("document", { documentElement: { dataset: root } });
  vi.stubGlobal("matchMedia", () => ({
    matches: deviceIsDark,
    addEventListener: (_type: "change", listener: typeof onDevice) => {
      onDevice = listener;
    },
  }));
  vi.stubGlobal("addEventListener", (_type: "storage", listener: typeof onStorage) => {
    onStorage = listener;
  });
});
afterEach(() => void vi.unstubAllGlobals());

/** Starts the store as the app does, and gives what a view reads from it. */
async function open() {
  const { startTheme, useTheme } = await import("./theme.ts");
  startTheme();
  return () => {
    let read!: ReturnType<typeof useTheme>;
    renderToStaticMarkup(
      createElement(() => {
        read = useTheme();
        return null;
      }),
    );
    return read;
  };
}

function changeDevice(dark: boolean) {
  deviceIsDark = dark;
  onDevice();
}

describe("the theme", () => {
  it("follows the device while there is no choice, and stores nothing", async () => {
    deviceIsDark = true;
    const view = await open();
    expect(root.theme).toBe("dark");
    changeDevice(false);
    expect(root.theme).toBe("light");
    expect(view()[0]).toBe("light");
    expect(stored.size).toBe(0);
  });

  it("switches on a press, and keeps the choice over the device and the next visit", async () => {
    const view = await open();
    view()[1]();
    expect(root.theme).toBe("dark");
    expect(view()[0]).toBe("dark");
    expect(stored.get(KEY)).toBe("dark");
    changeDevice(false);
    expect(root.theme).toBe("dark");

    vi.resetModules();
    delete root.theme;
    await open();
    expect(root.theme).toBe("dark");
  });

  it("follows a press in another tab, and the device again once the storage is cleared", async () => {
    const view = await open();
    stored.set(KEY, "dark");
    onStorage({ key: "airepetitor.lastProfile" });
    expect(root.theme).toBe("light");
    onStorage({ key: KEY });
    expect(root.theme).toBe("dark");
    expect(view()[0]).toBe("dark");
    stored.clear();
    onStorage({ key: null });
    expect(root.theme).toBe("light");
  });

  it("keeps the choice until the page closes when the storage is blocked", async () => {
    const blocked = () => {
      throw new Error("blocked");
    };
    vi.stubGlobal("localStorage", { getItem: blocked, setItem: blocked });
    const view = await open();
    view()[1]();
    expect(root.theme).toBe("dark");
    changeDevice(true);
    changeDevice(false);
    expect(root.theme).toBe("dark");
    view()[1]();
    expect(root.theme).toBe("light");
  });
});
