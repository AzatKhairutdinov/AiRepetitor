import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { LikeC4VitePlugin } from "likec4/vite-plugin";
import { defineConfig, type ProxyOptions } from "vite";

// API paths share prefixes with page routes (/profiles/…, /team/flows), so page navigations
// (Accept: text/html) stay with Vite and only API calls go to the Worker.
const api: ProxyOptions = {
  target: "http://localhost:8787",
  bypass: (req) => (req.headers.accept?.includes("text/html") ? req.url : undefined),
};

// The system map (architecture/) the page «Карта системы» draws.
const workspace = path.resolve(import.meta.dirname, "../../architecture");

export default defineConfig({
  plugins: [react(), tailwindcss(), LikeC4VitePlugin({ workspace })],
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
      ].map((p) => [p, api]),
    ),
  },
});
