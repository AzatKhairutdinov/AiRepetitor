import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { PRODUCT_NAME } from "./lib/product.ts";

const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");

/** The part of the name plugin these tests call. */
interface NamePlugin {
  name: string;
  transformIndexHtml: () => unknown;
}

describe("the page", async () => {
  const { default: config } = await import("../vite.config");
  const plugins = (config as { plugins: unknown[] }).plugins.flat(Infinity) as NamePlugin[];

  it("gets the product name in the tab title and in the label under the phone icon", () => {
    const plugin = plugins.find((p) => p.name === "product-name");
    expect(plugin?.transformIndexHtml()).toEqual([
      { tag: "title", children: PRODUCT_NAME, injectTo: "head" },
      {
        tag: "meta",
        attrs: { name: "apple-mobile-web-app-title", content: PRODUCT_NAME },
        injectTo: "head",
      },
    ]);
  });

  it("holds no name of its own", () => {
    expect(page).not.toMatch(/<title>|apple-mobile-web-app-title"|AiRepetitor/);
    expect(page).not.toContain(PRODUCT_NAME);
  });

  /** Runs the head script of the page, and gives the theme it marks on the page root. */
  const marked = (getItem: (key: string) => string | null, deviceIsDark: boolean) => {
    const script = /<head>[\s\S]*<script>([\s\S]*?)<\/script>[\s\S]*<\/head>/.exec(page)![1]!;
    const dataset: { theme?: string } = {};
    runInNewContext(script, {
      localStorage: { getItem },
      matchMedia: (query: string) => ({
        matches: query === "(prefers-color-scheme: dark)" && deviceIsDark,
      }),
      document: { documentElement: { dataset } },
    });
    return dataset.theme;
  };
  const stored = (value: string | null) => (key: string) =>
    key === "airepetitor.theme" ? value : null;

  it("marks the stored theme before the first paint, whatever the device asks for", () => {
    expect(marked(stored("light"), true)).toBe("light");
    expect(marked(stored("dark"), false)).toBe("dark");
  });

  it("marks the theme of the device without a stored choice, or with blocked storage", () => {
    const blocked = () => {
      throw new Error("blocked");
    };
    for (const getItem of [stored(null), stored("blue"), blocked]) {
      expect(marked(getItem, true)).toBe("dark");
      expect(marked(getItem, false)).toBe("light");
    }
  });

  it("links an icon for the tab and for both kinds of phone, and each file is there", () => {
    const links = [...page.matchAll(/<link rel="(?:icon|apple-touch-icon)"[^>]*href="\/([^"]+)"/g)];
    expect(links.map((link) => link[1])).toEqual([
      "logo-icon.svg",
      "icon-32.png",
      "icon-192.png",
      "apple-touch-icon.png",
    ]);
    for (const [, file] of links) {
      expect(existsSync(new URL(`../public/${file}`, import.meta.url)), file).toBe(true);
    }
  });
});
