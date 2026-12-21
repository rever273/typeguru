import { defineConfig } from "vitest/config";
import { blogIndex } from "./apps/web/blogIndex.ts";

export default defineConfig({
  // the blog's virtual modules (index, languages, interface texts) come from the same plugin the build uses
  plugins: [blogIndex()],
  test: {
    include: ["packages/*/test/**/*.test.ts", "apps/web/test/**/*.test.ts"],
    exclude: ["packages/*/test/legacy/**", "node_modules/**"],
  },
});
