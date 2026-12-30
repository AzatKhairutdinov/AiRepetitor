import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "./shared/env.ts";
import app from "./index.ts";
import { isSignedIn } from "./scopes/auth/index.ts";

// There is no database here, so the tests say what the session read answers.
vi.mock("./scopes/auth/index.ts", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  isSignedIn: vi.fn(),
}));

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

describe("the main address", () => {
  const startPage =
    '<link rel="canonical" href="__PUBLIC_ADDRESS__/"><img src="__PUBLIC_ADDRESS__/a">';
  const appPage = "the app";
  const fakeAssets = () => {
    const paths: string[] = [];
    const ASSETS = {
      fetch: async (request: Request) => {
        const { pathname } = new URL(request.url);
        paths.push(pathname);
        return new Response(pathname === "/start-page" ? startPage : appPage, {
          headers: { "content-type": "text/html", etag: '"file"' },
        });
      },
    } as unknown as Fetcher;
    return { paths, env: { ASSETS, BETTER_AUTH_URL: "https://bluepen.example/" } as Env };
  };
  const session = vi.mocked(isSignedIn);
  beforeEach(() => void session.mockReset().mockResolvedValue(false));

  it.each(["text/html,application/xhtml+xml", "*/*", "application/json", "image/png"])(
    "gives a signed-out person the start page when they accept %s",
    async (accept) => {
      const { paths, env } = fakeAssets();
      const res = await app.request("/", { headers: { accept } }, env);
      expect(await res.text()).toBe(
        '<link rel="canonical" href="https://bluepen.example/"><img src="https://bluepen.example/a">',
      );
      expect(paths).toEqual(["/start-page"]);
      expect(res.headers.get("cache-control")).toBe("private, no-cache");
      expect(res.headers.get("content-type")).toBe("text/html");
      expect(res.headers.get("etag")).toBeNull();
    },
  );

  it("gives a signed-in person the app", async () => {
    session.mockResolvedValue(true);
    const { paths, env } = fakeAssets();
    const res = await app.request("/?from=a", { headers: { accept: "text/html" } }, env);
    expect(await res.text()).toBe(appPage);
    expect(paths).toEqual(["/"]);
    expect(res.headers.get("cache-control")).toBe("private, no-cache");
  });

  it("gives the app, not the start page, when the session cannot be read", async () => {
    session.mockRejectedValue(new Error("no database"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { paths, env } = fakeAssets();
    const res = await app.request("/", {}, env);
    expect(await res.text()).toBe(appPage);
    expect(paths).toEqual(["/"]);
    expect(res.headers.get("cache-control")).toBe("private, no-cache");
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });

  it("answers HEAD by the same rule", async () => {
    const { paths, env } = fakeAssets();
    const out = await app.request("/", { method: "HEAD" }, env);
    session.mockResolvedValue(true);
    const signedIn = await app.request("/", { method: "HEAD" }, env);
    expect(paths).toEqual(["/start-page", "/"]);
    for (const res of [out, signedIn]) {
      expect(res.headers.get("cache-control")).toBe("private, no-cache");
    }
  });

  it.each([
    "/start-page",
    "/start-page.html",
    "/start-page/",
    "/start-page/index.html",
    "/start%2Dpage",
  ])("gives the app at %s, the address of the file", async (path) => {
    const { paths, env } = fakeAssets();
    const res = await app.request(path, { headers: { accept: "text/html" } }, env);
    expect(await res.text()).toBe(appPage);
    expect(paths).toEqual(["/"]);
  });

  it("leaves every other address as it was, and reads no session for it", async () => {
    const { paths, env } = fakeAssets();
    await app.request("/sign-in", { headers: { accept: "text/html" } }, env);
    await app.request("/", { method: "POST" }, env);
    expect(paths).toEqual(["/sign-in"]);
    expect(session).not.toHaveBeenCalled();
  });

  it("answers 404 without the web build, as before", async () => {
    expect((await app.request("/")).status).toBe(404);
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
