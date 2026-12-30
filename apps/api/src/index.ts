import routes from "@airepetitor/contract/server";
import {
  isStartPageFile,
  PUBLIC_ADDRESS_MARK,
  START_PAGE_PATH,
} from "@airepetitor/formats/start-page";
import { Hono } from "hono";
import { createAuth, isSignedIn } from "./scopes/auth/index.ts";
import type { Env } from "./shared/env.ts";
import { workerOnly } from "./scopes/extraction/index.ts";
import { lookForUploadsToPurge } from "./scopes/lifecycle/index.ts";
import { lookForOneTimeJobs, lookForProcessingToResume } from "./scopes/orchestration/index.ts";
import { localStorageRoutes } from "./shared/storage.ts";
import { teamOnly } from "./scopes/teamAccess/index.ts";
import { lookForOldMistakes, tutorOnly } from "./scopes/tutor/index.ts";

const app = new Hono<{ Bindings: Env }>();

// A restart kills the Workflow runs that were working. The first request after the start, and then
// a request every 5 minutes at most, looks for their Materials and starts their Processing again
// from the saved result. The same requests start the one-time jobs on data from before an update,
// and delete the files that arrived after the delete of an uploading Material, and the mistakes of
// class learners that are older than 60 days.
// Workers have no start hook; an app that serves a page has started.
app.use(async (c, next) => {
  const looks = [
    c.env?.PROCESSING ? lookForProcessingToResume(c.env) : null,
    c.env?.ONE_TIME_JOBS ? lookForOneTimeJobs(c.env) : null,
    c.env?.DB ? lookForUploadsToPurge(c.env) : null,
    c.env?.DB ? lookForOldMistakes(c.env) : null,
  ];
  for (const look of looks) {
    if (!look) continue;
    try {
      c.executionCtx.waitUntil(look);
    } catch {
      // Without an execution context (Node tests) the promise runs on its own.
    }
  }
  await next();
});

// Paths that only the API answers. Page routes share other prefixes (/profiles/…, /team/…).
const API_ONLY = /^\/(api|health|storage|worker)(\/|$)/;
const isRead = (method: string) => method === "GET" || method === "HEAD";

// The main address gives the start page to a signed-out person, and the app to everybody else,
// whatever the request accepts (ADR 0087). A session that cannot be read gives the app too: the app
// tries again and says what is wrong, and the start page would tell a Learner that they are out.
app.get("/", async (c, next) => {
  const assets = c.env?.ASSETS;
  if (!assets) return next();
  const signedIn = await isSignedIn(c).catch((error: unknown) => {
    console.error("The session was not read for the main address", error);
    return true;
  });
  const start = signedIn
    ? null
    : await assets.fetch(new Request(new URL(START_PAGE_PATH, c.req.url)));
  let page: Response;
  if (start?.ok) {
    const address = c.env.BETTER_AUTH_URL.replace(/\/$/, "");
    page = new Response(
      (await start.text()).replaceAll(PUBLIC_ADDRESS_MARK, () => address),
      start,
    );
    // They describe the file, not the page with the address in it.
    page.headers.delete("content-length");
    page.headers.delete("etag");
  } else {
    const app = await assets.fetch(c.req.raw);
    page = new Response(app.body, app);
  }
  // The same address answers differently after a sign-in or a sign-out.
  page.headers.set("cache-control", "private, no-cache");
  return page;
});

// The file of the start page has no address of its own: a read of it gets the app.
app.use(async (c, next) => {
  if (c.env?.ASSETS && isRead(c.req.method) && isStartPageFile(c.req.path)) {
    return c.env.ASSETS.fetch(new Request(new URL("/", c.req.url), c.req.raw));
  }
  await next();
});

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
// The Tutor's cabinet: accounts with Tutor access only.
app.use("/tutor/*", tutorOnly);
app.route("/", routes);

// Files of the web build (/assets/…, icons) match no API route.
app.notFound((c) => {
  if (c.env?.ASSETS && isRead(c.req.method) && !API_ONLY.test(c.req.path)) {
    return c.env.ASSETS.fetch(c.req.raw);
  }
  return c.text("404 Not Found", 404);
});

export default app;
