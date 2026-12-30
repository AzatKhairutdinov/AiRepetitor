import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

/** The rules of a Workers `_headers` file: a path line, then indented `Name: value` lines. */
function rules(file: string): Map<string, Map<string, string>> {
  const result = new Map<string, Map<string, string>>();
  let current: Map<string, string> | undefined;
  for (const line of file.split("\n")) {
    if (line.trim() === "" || line.startsWith("#")) continue;
    if (!/^\s/.test(line)) {
      current = new Map();
      result.set(line.trim(), current);
    } else {
      const [name, ...value] = line.trim().split(":");
      current?.set(name.toLowerCase(), value.join(":").trim());
    }
  }
  return result;
}

/** The part of the Vite build options these tests read. */
interface BuildOptions {
  target: string[];
  sourcemap?: boolean;
  rolldownOptions: {
    output: { codeSplitting: { groups: { name: string; test: RegExp; entriesAware?: boolean }[] } };
  };
}

const headers = rules(read("../public/_headers"));
const viteConfig = read("../vite.config.ts");

describe("cache of the web build", () => {
  it("keeps hashed files for one year", () => {
    const cache = headers.get("/assets/*")?.get("cache-control") ?? "";
    expect(cache).toContain("max-age=31536000");
    expect(cache).toContain("immutable");
  });

  it("leaves the page with the short default cache", () => {
    const paths = [...headers.keys()].filter((path) => path !== "/assets/*");
    expect(paths).toEqual([]);
  });

  it("keeps the build files with a hash in /assets", () => {
    // Vite's defaults put the hashed files in /assets; a change here would move them out of the rule.
    expect(viteConfig).not.toMatch(/assetsDir|entryFileNames|chunkFileNames|assetFileNames/);
  });
});

describe("options of the production build", async () => {
  const { default: config } = await import("../vite.config");
  const build = (config as { build: BuildOptions }).build;
  const core = build.rolldownOptions.output.codeSplitting.groups.find(
    (group) => group.name === "core",
  );
  const pnpm = (name: string) =>
    `/repo/node_modules/.pnpm/${name}@1.0.0/node_modules/${name}/index.js`;

  it("puts the core libraries in one chunk named core", () => {
    for (const name of [
      "react",
      "react-dom",
      "scheduler",
      "react-router",
      "@tanstack/react-query",
    ]) {
      expect(core?.test.test(pnpm(name)), name).toBe(true);
    }
  });

  it("splits that chunk by page, so the start page loads neither the router nor the queries", () => {
    expect(core?.entriesAware).toBe(true);
  });

  it("leaves the libraries of one page and the app code out of the core chunk", () => {
    expect(core?.test.test(pnpm("react-markdown"))).toBe(false);
    expect(core?.test.test(pnpm("elkjs"))).toBe(false);
    expect(core?.test.test("/repo/apps/web/src/main.tsx")).toBe(false);
  });

  it("ships no source maps", () => {
    expect(build.sourcemap ?? false).toBe(false);
  });

  it("targets Safari 17.5, which draws light-dark() colours, so the CSS has no fallback for them", () => {
    expect(build.target).toContain("safari17.5");
  });
});
