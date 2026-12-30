import path from "node:path";
import { configDefaults, defineConfig } from "vitest/config";

// The web parts import each other as "@/…" (apps/web/tsconfig.json paths); tests need the same alias.
// Two projects: the API tests that need D1 and R2 run inside workerd (apps/api/vitest.config.ts); every
// other test runs in Node. The two lists of API test files below and in that config must stay the same.
export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "apps/web/src") } },
  oxc: { jsx: { runtime: "automatic" } },
  test: {
    projects: [
      "apps/api",
      {
        extends: true,
        test: {
          name: "node",
          exclude: [
            ...configDefaults.exclude,
            "apps/api/src/auth.test.ts",
            "apps/api/src/uploadMaterial.test.ts",
            "apps/api/src/classProfiles.test.ts",
            "apps/api/src/invitations.test.ts",
            "apps/api/src/onboarding.test.ts",
            "apps/api/src/scopes/playbook/playbook.test.ts",
            "apps/api/src/scopes/workouts/workouts.test.ts",
            "apps/api/src/scopes/workouts/wordHelp.test.ts",
            "apps/api/src/scopes/textbook/ruleCheck.test.ts",
            "apps/api/src/scopes/textbook/wordTranslate.test.ts",
            "apps/api/src/scopes/textbook/addWord.test.ts",
            "apps/api/src/scopes/textbook/lessonCopy.test.ts",
          ],
        },
      },
    ],
  },
});
