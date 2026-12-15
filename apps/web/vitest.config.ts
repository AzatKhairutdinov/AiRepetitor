import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

/**
 * Screenshot tests: each screen in its main state, once in the light and once in the dark scheme.
 * Run them with `pnpm exec vitest run --config apps/web/vitest.config.ts`; the full check does.
 * The root `vitest run` has its own config and reads only `*.test.*` files, so it skips these.
 *
 * Make or change the reference images only in the workspace image, where the browser and the
 * fonts are the ones CI has: `pnpm exec vitest run --config apps/web/vitest.config.ts --update`.
 * The language, the time zone and the font are fixed here and in `src/screenshot/setup.ts`.
 */
const scheme = (colorScheme: "light" | "dark") => ({
  browser: "chromium" as const,
  name: colorScheme,
  provider: playwright({
    contextOptions: {
      colorScheme,
      locale: "ru-RU",
      timezoneId: "UTC",
      reducedMotion: "reduce",
      deviceScaleFactor: 1,
    },
  }),
});

export default defineConfig({
  root: import.meta.dirname,
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    include: ["src/**/*.screenshot.tsx"],
    setupFiles: ["src/screenshot/setup.ts"],
    browser: {
      enabled: true,
      headless: true,
      // A failed comparison leaves its diff in `.vitest-attachments`, not next to the references.
      screenshotFailures: false,
      viewport: { width: 1280, height: 800 },
      instances: [scheme("light"), scheme("dark")],
    },
  },
});
