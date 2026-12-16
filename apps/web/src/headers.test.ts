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
