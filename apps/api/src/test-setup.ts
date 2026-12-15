// Runs in workerd before each test file: the real migrations on the test database.
import { applyD1Migrations, type D1Migration } from "cloudflare:test";
import { env } from "cloudflare:workers";

type TestEnv = { DB: D1Database; TEST_MIGRATIONS: D1Migration[] };
const { DB, TEST_MIGRATIONS } = env as unknown as TestEnv;

await applyD1Migrations(DB, TEST_MIGRATIONS);
