import path from "node:path";
import { defineConfig } from "vitest/config";

// The web parts import each other as "@/…" (apps/web/tsconfig.json paths); tests need the same alias.
export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "apps/web/src") } },
  oxc: { jsx: { runtime: "automatic" } },
});
