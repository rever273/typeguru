import { defineConfig } from "vitest/config";
import { blogIndex } from "./apps/web/blogIndex.ts";
import { siteContent } from "./apps/web/siteContent.ts";

export default defineConfig({
  // the blog's virtual modules (index, languages, interface texts) come from the same plugin the build uses
  plugins: [siteContent(), blogIndex()],
  test: {
    include: ["packages/*/test/**/*.test.ts", "apps/web/test/**/*.test.ts"],
    exclude: ["node_modules/**"],
  },
});
