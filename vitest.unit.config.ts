import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["packages/*/test/**/*.test.ts", "apps/web/test/**/*.test.ts"],
    exclude: ["packages/*/test/legacy/**", "node_modules/**"],
  },
});
