import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Env } from "./shared/env.ts";
import app from "./index.ts";

describe("GET /health", () => {
  it("returns ok", async () => {
    const res = await app.request("/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok" });
  });
});

describe("web build in the Worker", () => {
  const html = { accept: "text/html,application/xhtml+xml" };
  const fakeAssets = () => {
    const paths: string[] = [];
    const ASSETS = {
      fetch: async (request: Request) => {
        paths.push(new URL(request.url).pathname);
        return new Response("from assets");
      },
    } as unknown as Fetcher;
    return { paths, env: { ASSETS } as Env };
  };

  it("sends an HTML navigation to the web build", async () => {
    const { paths, env } = fakeAssets();
    const res = await app.request("/profiles/x", { headers: html }, env);
    expect(await res.text()).toBe("from assets");
    expect(paths).toEqual(["/profiles/x"]);
  });

  it("sends a HEAD navigation to the web build", async () => {
    const { paths, env } = fakeAssets();
    await app.request("/team/flows", { method: "HEAD", headers: html }, env);
    expect(paths).toEqual(["/team/flows"]);
  });

  it("keeps a JSON call to the same path with the API", async () => {
    const { paths, env } = fakeAssets();
    await app.request("/profiles/x", { headers: { accept: "application/json" } }, env);
    expect(paths).toEqual([]);
  });

  it("keeps a POST with the API even when it accepts HTML", async () => {
    const { paths, env } = fakeAssets();
    await app.request("/profiles/x", { method: "POST", headers: html }, env);
    expect(paths).toEqual([]);
  });

  it.each(["/api/auth/get-session", "/health", "/storage/x", "/worker/next"])(
    "never sends %s to the web build",
    async (path) => {
      const { paths, env } = fakeAssets();
      await app.request(path, { headers: html }, env);
      await app.request(path, {}, env);
      expect(paths).toEqual([]);
    },
  );

  it("sends a file that no API route matches to the web build", async () => {
    const { paths, env } = fakeAssets();
    const res = await app.request("/assets/index-abc.js", {}, env);
    expect(await res.text()).toBe("from assets");
    expect(paths).toEqual(["/assets/index-abc.js"]);
  });

  it("answers 404 for an unknown API path, not the web build", async () => {
    const { paths, env } = fakeAssets();
    const res = await app.request("/api/unknown", {}, env);
    expect(res.status).toBe(404);
    expect(paths).toEqual([]);
  });

  it("answers as before without the binding", async () => {
    const page = await app.request("/profiles/x", { headers: html });
    expect(page.status).not.toBe(200);
    const missing = await app.request("/assets/index-abc.js");
    expect(missing.status).toBe(404);
    expect(await missing.text()).toBe("404 Not Found");
  });
});

describe("wrangler.prod.toml", () => {
  const read = (name: string) => readFileSync(`${import.meta.dirname}/../${name}`, "utf8");
  const bindings = (toml: string) =>
    [...toml.matchAll(/^\s*binding\s*=\s*"(\w+)"/gm)].map((m) => m[1]).sort();

  it("binds the web build and the same bindings as the development configuration", () => {
    const dev = read("wrangler.toml");
    const prod = read("wrangler.prod.toml");
    expect(bindings(prod)).toEqual([...bindings(dev), "ASSETS"].sort());
  });

  it("has no scheduled triggers", () => {
    expect(read("wrangler.prod.toml")).not.toMatch(/^\s*(\[triggers\]|crons\s*=)/m);
  });

  it("does not put the web build in the development configuration", () => {
    expect(read("wrangler.toml")).not.toMatch(/^\s*\[assets\]/m);
  });
});
