import routes from "@airepetitor/contract/server";
import { Hono } from "hono";
import { createAuth } from "./scopes/auth/index.ts";
import type { Env } from "./shared/env.ts";
import { workerOnly } from "./scopes/extraction/index.ts";
import { recoverProcessing } from "./scopes/orchestration/index.ts";
import { localStorageRoutes } from "./shared/storage.ts";
import { teamOnly } from "./scopes/teamAccess/index.ts";

const app = new Hono<{ Bindings: Env }>();

// A restart kills the Workflow runs that were working. The first request after the start looks
// once for their Materials and starts their Processing again from the saved result. Workers have
// no start hook; an app that serves a page has started. A look that failed is made again.
let recovery: Promise<void> | null = null;
app.use(async (c, next) => {
  if (c.env?.PROCESSING && !recovery) {
    const started = recoverProcessing(c.env).catch((error) => {
      console.error("Could not look for Processing to resume after the start", error);
      recovery = null;
    });
    recovery = started;
    try {
      c.executionCtx.waitUntil(started);
    } catch {
      // Without an execution context (Node tests) the promise runs on its own.
    }
  }
  await next();
});

// Paths that only the API answers. Page routes share other prefixes (/profiles/…, /team/…).
const API_ONLY = /^\/(api|health|storage|worker)(\/|$)/;
const isRead = (method: string) => method === "GET" || method === "HEAD";

// Production serves the web build from the same Worker (wrangler.prod.toml binds ASSETS).
// Page navigations (Accept: text/html) go to the build, as the dev proxy does in vite.config.ts.
// Without the binding nothing changes (`c.env` is also unset when a test calls `app.request` bare).
app.use(async (c, next) => {
  if (
    c.env?.ASSETS &&
    isRead(c.req.method) &&
    !API_ONLY.test(c.req.path) &&
    c.req.header("accept")?.includes("text/html")
  ) {
    return c.env.ASSETS.fetch(c.req.raw);
  }
  await next();
});

// Better Auth owns /api/auth/* (not described in TypeSpec; see ADR 0002).
app.on(["POST", "GET"], "/api/auth/*", (c) => createAuth(c.env).handler(c.req.raw));
// Local stand-in for R2 presigned links (raw bytes, not a product API).
app.route("/", localStorageRoutes);
// The worker protocol (ADR 0003): token and protocol version before anything else.
app.use("/worker/*", workerOnly);
// Team pages: the "team" role only.
app.use("/team/*", teamOnly);
app.route("/", routes);

// Files of the web build (/assets/…, icons) match no API route.
app.notFound((c) => {
  if (c.env?.ASSETS && isRead(c.req.method) && !API_ONLY.test(c.req.path)) {
    return c.env.ASSETS.fetch(c.req.raw);
  }
  return c.text("404 Not Found", 404);
});

export default app;
