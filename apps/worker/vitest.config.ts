import path from "node:path";
import { fileURLToPath } from "node:url";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";
import { layoutExtensionTriggers } from "../../scripts/layout-migration.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..", "..");

// The Worker tests run inside the Workers runtime (Miniflare) with a local D1 database; nothing here talks to a Cloudflare account.
export default defineConfig(async () => {
  const migrations = await readD1Migrations(path.join(root, "migrations"));
  migrations.find(({ name }) => name === "0027_typing_profiles.sql")?.queries.push(...layoutExtensionTriggers());
  return {
    root: here,
    // model file is bundled into the Worker as a data URL (see src/keyData.ts)
    assetsInclude: ["**/*.data"],
    plugins: [
      cloudflareTest({
        main: "./src/index.ts",
        miniflare: {
          compatibilityDate: "2026-11-01",
          compatibilityFlags: ["nodejs_als"],
          d1Databases: ["DB"],
          durableObjects: { CHAT: { className: "ChatRoom", useSQLite: true } },
          bindings: {
            TEST_MIGRATIONS: migrations,
            // test-only values: no real key, secret or account is used by any automated test
            APP_ENV: "test",
            APP_URL: "http://example.test",
            BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-0123456789",
            GOOGLE_CLIENT_ID: "test-google-client-id",
            GOOGLE_CLIENT_SECRET: "test-google-client-secret",
            GITHUB_CLIENT_ID: "test-github-client-id",
            GITHUB_CLIENT_SECRET: "test-github-client-secret",
          },
        },
      }),
    ],
    test: {
      include: ["test/**/*.test.ts"],
      setupFiles: ["./test/setup.ts"],
      // every test makes the database anew from all migrations and some play hundreds of requests: 5 s is not enough on a busy computer
      testTimeout: 20_000,
    },
  };
});
