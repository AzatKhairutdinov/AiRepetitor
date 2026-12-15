// How dependency-cruiser finds the "@/…" imports of the web app (apps/web/tsconfig.json, apps/web/vite.config.ts).
// It reads `resolve` from a webpack-style config; the tsconfig route reads paths against the working
// directory, not against apps/web. The rules are in .dependency-cruiser.cjs.
const path = require("node:path");

module.exports = {
  resolve: { alias: { "@": path.resolve(__dirname, "apps/web/src") } },
};
