import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { LikeC4VitePlugin } from "likec4/vite-plugin";
import { defineConfig, type Plugin, type ProxyOptions } from "vite";
import { PRODUCT_NAME } from "./src/lib/product.ts";
import { startPage } from "./startPagePlugin.ts";

// Where `mise run dev` serves the API.
const API = "http://localhost:8787";

// API paths share prefixes with page routes (/profiles/…, /team/flows), so page navigations
// (Accept: text/html) stay with Vite and only API calls go to the Worker.
const api: ProxyOptions = {
  target: API,
  bypass: (req) => (req.headers.accept?.includes("text/html") ? req.url : undefined),
};

// The system map (architecture/) the page «Карта системы» draws.
const workspace = path.resolve(import.meta.dirname, "../../architecture");

// The page takes the product name from the one place that holds it: the title of the tab, which is also
// the label under an Android icon, and the label under an iPhone icon. The start page has a title of
// its own (startPagePlugin.ts).
const productName: Plugin = {
  name: "product-name",
  transformIndexHtml: (_html: string, page?: { filename: string }) => [
    ...(page?.filename.endsWith("start-page.html")
      ? []
      : [{ tag: "title", children: PRODUCT_NAME, injectTo: "head" as const }]),
    {
      tag: "meta",
      attrs: { name: "apple-mobile-web-app-title", content: PRODUCT_NAME },
      injectTo: "head",
    },
  ],
};

export default defineConfig({
  plugins: [react(), tailwindcss(), LikeC4VitePlugin({ workspace }), productName, startPage(API)],
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "src") },
  },
  // The LikeC4 component and the app must share one React and one copy of the LikeC4 libraries,
  // or its hooks fail: the same list the `likec4` command pre-bundles.
  optimizeDeps: {
    include: [
      "react",
      "react-dom",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
      "react-dom/client",
      "likec4/vite-plugin/internal",
      "likec4/react",
      "likec4/model",
    ],
  },
  // Production build. Each option here moved a measured number (before → after):
  // - target: Safari 17.5 and Chrome 123 draw light-dark(), so the CSS drops its fallback for it:
  //   47933 → 46540 bytes of CSS. The JS stays the same size at any target, the code is already modern.
  // - core chunk: React, the router and the query library get their own file, whose name changes only
  //   when one of them is upgraded. A release of the app then fetches the 42 kB app chunk and not the
  //   113 kB one that held these libraries. First load, gzip: 160.9 → 159.6 kB.
  //   `entriesAware` splits it by the pages that use each part, so the start page gets React and
  //   neither the router nor the query library.
  // There is no sourcemap option: Vite ships no source maps by default, and a test keeps it so.
  build: {
    target: ["chrome123", "edge123", "firefox120", "safari17.5"],
    rolldownOptions: {
      // The app, and the page a signed-out person sees at the main address (ADR 0087).
      input: {
        index: path.resolve(import.meta.dirname, "index.html"),
        "start-page": path.resolve(import.meta.dirname, "start-page.html"),
      },
      output: {
        codeSplitting: {
          groups: [
            {
              name: "core",
              entriesAware: true,
              test: /node_modules[\\/](?:react|react-dom|scheduler|react-router|@tanstack[\\/]react-query|@tanstack[\\/]query-core)[\\/]/,
            },
          ],
        },
      },
    },
  },
  server: {
    // `mise run dev:lan` opens the dev server to the local network under a .local name.
    host: process.env.DEV_LAN ? "0.0.0.0" : undefined,
    allowedHosts: [".local"],
    proxy: Object.fromEntries(
      [
        "/health",
        "/api",
        "/languages",
        "/profiles",
        "/materials",
        "/storage",
        "/team",
        "/sources",
        "/tutor",
        "/invitations",
        "/onboarding",
      ].map((p) => [p, api]),
    ),
  },
});
