import { existsSync, readFileSync } from "node:fs";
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
