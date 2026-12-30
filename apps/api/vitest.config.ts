import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

/**
 * The API tests that use D1 and R2 run inside workerd, where both are native bindings. Every
 * other test, `index.test.ts` among them, reads files and runs in Node: the root config
 * (`vitest.config.ts`) excludes the files listed here from its Node project.
 */
export default defineConfig(async () => {
  const migrations = await readD1Migrations(path.join(import.meta.dirname, "migrations"));
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: path.join(import.meta.dirname, "wrangler.toml") },
        // `src/test-setup.ts` applies them to the database before each test file.
        miniflare: { bindings: { TEST_MIGRATIONS: migrations } },
      }),
    ],
    test: {
      name: "api",
      include: [
        "src/auth.test.ts",
        "src/uploadMaterial.test.ts",
        "src/classProfiles.test.ts",
        "src/invitations.test.ts",
        "src/onboarding.test.ts",
        "src/scopes/playbook/playbook.test.ts",
        "src/scopes/workouts/workouts.test.ts",
        "src/scopes/workouts/wordHelp.test.ts",
        "src/scopes/textbook/ruleCheck.test.ts",
        "src/scopes/textbook/wordTranslate.test.ts",
        "src/scopes/textbook/addWord.test.ts",
        "src/scopes/textbook/lessonCopy.test.ts",
      ],
      setupFiles: ["src/test-setup.ts"],
    },
  };
});
