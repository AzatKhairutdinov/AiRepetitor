import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { PRODUCT_NAME } from "./lib/product.ts";

const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");

/** The part of the name plugin these tests call. */
interface NamePlugin {
  name: string;
  transformIndexHtml: () => unknown;
}

/** Runs the head script of a page, and gives the script itself. */
const themeScript = (html: string) =>
  /<head>[\s\S]*<script>([\s\S]*?)<\/script>[\s\S]*<\/head>/.exec(html)![1]!;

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
    const script = themeScript(page);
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

/** A tag that a plugin adds to a page. */
interface Tag {
  tag: string;
  attrs?: Record<string, string>;
  children?: string;
}

/** The part of the plugins these tests call for the start page. */
interface PagePlugin {
  name: string;
  transformIndexHtml?: (
    html: string,
    page: { filename: string },
  ) => Tag[] | Promise<{ tags: Tag[] } | undefined> | undefined;
}

describe("the start page", { timeout: 60_000 }, async () => {
  const file = new URL("../start-page.html", import.meta.url);
  const source = readFileSync(file, "utf8");
  const { default: config } = await import("../vite.config");
  const plugins = (config as { plugins: unknown[] }).plugins.flat(Infinity) as PagePlugin[];

  /** The tags that the two plugins of this repository add to the start page. */
  const tags: Tag[] = [];
  for (const plugin of plugins.filter((p) => ["product-name", "start-page"].includes(p.name))) {
    const result = await plugin.transformIndexHtml!(source, { filename: fileURLToPath(file) });
    tags.push(...(Array.isArray(result) ? result : result!.tags));
  }
  const titles = tags.filter((t) => t.tag === "title").map((t) => t.children);
  const content = (name: string) =>
    tags.filter((t) => (t.attrs?.name ?? t.attrs?.property) === name).map((t) => t.attrs?.content);
  const title = "Конспекты и тренировки по вашим урокам языка | Bluepen";

  it("declares Russian, has one title and one description", () => {
    expect(source).toContain('<html lang="ru">');
    expect(source).not.toContain("<title>");
    expect(titles).toEqual([title]);
    expect(content("description")).toEqual([
      "Загрузите запись, фото тетради и файлы с урока. Bluepen сделает конспект, упражнения и словарь с новыми словами.",
    ]);
  });

  it("gives its public address and, for a messenger, the title, description and picture", () => {
    const canonical = tags.find((t) => t.attrs?.rel === "canonical");
    expect(canonical?.attrs?.href).toBe("__PUBLIC_ADDRESS__/");
    expect(content("og:url")).toEqual(["__PUBLIC_ADDRESS__/"]);
    expect(content("og:title")).toEqual([title]);
    expect(content("og:description")).toEqual(content("description"));
    expect(content("og:image")).toEqual(["__PUBLIC_ADDRESS__/share-card.png"]);
  });

  it("has the picture of its link, 1200 by 630", () => {
    const png = readFileSync(new URL("../public/share-card.png", import.meta.url));
    // The width and the height stand at these places of every PNG.
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
  });

  it("marks the theme by the same script as the app", () => {
    expect(themeScript(source)).toBe(themeScript(page));
  });
});

/** A request as the development server gets it. */
interface DevRequest {
  url: string;
  method: string;
  headers: { cookie?: string };
}

describe("the main address in development", async () => {
  const { startPage } = await import("../startPagePlugin.ts");
  let handle: (request: DevRequest, response: unknown, next: () => void) => Promise<void>;
  const plugin = startPage("http://api") as unknown as { configureServer: (s: unknown) => void };
  plugin.configureServer({ middlewares: { use: (h: typeof handle) => (handle = h) } });

  /** The file the server gives for a request, when the API answers the session read so. */
  const served = async (url: string, session: () => Promise<Response>, method = "GET") => {
    vi.stubGlobal("fetch", vi.fn(session));
    onTestFinished(() => void vi.unstubAllGlobals());
    const request = { url, method, headers: { cookie: "a=b" } };
    await handle(request, undefined, () => {});
    return request.url;
  };
  const signedOut = async () => Response.json(null);
  const signedIn = async () => Response.json({ user: { id: "u" } });

  it("gives the start page to a signed-out person only", async () => {
    expect(await served("/", signedOut)).toBe("/start-page.html");
    expect(await served("/?from=a", signedOut, "HEAD")).toBe("/start-page.html?from=a");
    expect(await served("/", signedIn)).toBe("/index.html");
  });

  it("gives the app when the session cannot be read", async () => {
    expect(await served("/", async () => new Response("no", { status: 500 }))).toBe("/index.html");
    expect(await served("/", () => Promise.reject(new Error("down")))).toBe("/index.html");
  });

  it("gives the app at the address of the file, and leaves other addresses", async () => {
    expect(await served("/start-page.html", signedOut)).toBe("/index.html");
    expect(await served("/start-page", signedOut)).toBe("/index.html");
    expect(await served("/sign-in", signedOut)).toBe("/sign-in");
    expect(await served("/", signedOut, "POST")).toBe("/");
  });
});
