import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type ProxyOptions } from "vite";

// API paths share prefixes with page routes (/profiles/…, /team/flows), so page navigations
// (Accept: text/html) stay with Vite and only API calls go to the Worker.
const api: ProxyOptions = {
  target: "http://localhost:8787",
  bypass: (req) => (req.headers.accept?.includes("text/html") ? req.url : undefined),
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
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
