import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  isStartPageFile,
  PUBLIC_ADDRESS_MARK,
  type StartPageParts,
} from "@airepetitor/formats/start-page";
import react from "@vitejs/plugin-react";
import { build, type HtmlTagDescriptor, type Plugin, type Rolldown } from "vite";

/** The page of the build that the plugin fills, next to index.html. */
const PAGE = "start-page.html";
const RENDER = "src/scopes/auth/startRender.tsx";

/**
 * Renders the page for the build. A build of its own for the server gives the files of the page the
 * same addresses as the build for the browser, e.g. a small picture inside the markup, so React
 * takes over the markup as it is.
 */
async function renderBuilt(): Promise<StartPageParts> {
  const root = import.meta.dirname;
  const built = await build({
    configFile: false,
    root,
    logLevel: "warn",
    plugins: [react()],
    resolve: { alias: { "@": path.join(root, "src") } },
    // One file with all it needs: it runs from a folder of its own.
    ssr: { noExternal: true },
    build: { ssr: RENDER, write: false, rolldownOptions: { output: { codeSplitting: false } } },
  });
  const [{ output }] = [built].flat() as Rolldown.RolldownOutput[];
  const folder = await mkdtemp(path.join(tmpdir(), "start-page-"));
  try {
    const file = path.join(folder, "render.mjs");
    await writeFile(file, output[0].code);
    const module = await import(/* @vite-ignore */ pathToFileURL(file).href);
    return (module.renderStartPage as () => StartPageParts)();
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

/** What a search engine and a messenger read. The API writes the public address over the mark. */
function headTags({ title, description }: StartPageParts): HtmlTagDescriptor[] {
  const address = `${PUBLIC_ADDRESS_MARK}/`;
  const meta = (attrs: Record<string, string>): HtmlTagDescriptor => ({
    tag: "meta",
    attrs,
    injectTo: "head",
  });
  return [
    { tag: "title", children: title, injectTo: "head" },
    meta({ name: "description", content: description }),
    { tag: "link", attrs: { rel: "canonical", href: address }, injectTo: "head" },
    meta({ property: "og:type", content: "website" }),
    meta({ property: "og:locale", content: "ru_RU" }),
    meta({ property: "og:title", content: title }),
    meta({ property: "og:description", content: description }),
    meta({ property: "og:url", content: address }),
    meta({ property: "og:image", content: `${PUBLIC_ADDRESS_MARK}/share-card.png` }),
    meta({ property: "og:image:width", content: "1200" }),
    meta({ property: "og:image:height", content: "630" }),
  ];
}

/** Whether the API says the browser with these cookies is signed out; no answer is not a «yes». */
async function isSignedOut(api: string, cookie: string): Promise<boolean> {
  try {
    const answer = await fetch(`${api}/api/auth/get-session?disableRefresh=true`, {
      headers: { cookie },
    });
    return answer.ok && (await answer.json()) === null;
  } catch {
    return false;
  }
}

/**
 * The start page of the app (ADR 0087): it writes the page and its head tags into start-page.html.
 * In development it also gives the main address the rule of the API (apps/api/src/index.ts).
 */
export function startPage(api: string): Plugin {
  return {
    name: "start-page",
    async transformIndexHtml(html, { filename, server }) {
      if (path.basename(filename) !== PAGE) {
        return;
      }
      const page: StartPageParts = server
        ? (await server.ssrLoadModule(`/${RENDER}`)).renderStartPage()
        : await renderBuilt();
      return {
        html: html.replace("<!--start-page-->", () => page.body),
        tags: headTags(page),
      };
    },
    configureServer(server) {
      server.middlewares.use(async (request, _response, next) => {
        const { pathname, search } = new URL(request.url ?? "/", "http://dev");
        const read = request.method === "GET" || request.method === "HEAD";
        if (read && isStartPageFile(pathname)) {
          request.url = `/index.html${search}`;
        } else if (read && pathname === "/") {
          const signedOut = await isSignedOut(api, request.headers.cookie ?? "");
          request.url = `/${signedOut ? PAGE : "index.html"}${search}`;
        }
        next();
      });
    },
  };
}
