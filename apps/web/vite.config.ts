import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..", "..");

// One command, one origin: Vite serves the SPA and runs the Worker (Miniflare, local D1) next to it, so /api/* is the same origin in
// development and in production. The local database lives in <repo>/.wrangler/state, the same place `npm run db:migrate:local` writes to.
/** the build writes the licences of the bundled libraries; in development the same address lists those of the declared dependencies */
const devLicences = (): Plugin => ({
  name: "typeguru-dev-licences",
  apply: "serve",
  configureServer(server) {
    server.middlewares.use("/third-party-licenses.txt", (_request, response) => {
      const { dependencies } = JSON.parse(readFileSync(path.join(here, "package.json"), "utf8")) as { dependencies: Record<string, string> };
      const text = Object.keys(dependencies).filter((name) => !name.startsWith("@typeguru/")).map((name) => {
        const dir = path.join(root, "node_modules", name);
        const file = existsSync(dir) ? readdirSync(dir).find((f) => /^licen[cs]e/i.test(f)) : undefined;
        return `## ${name} ${dependencies[name]}\n\n${file ? readFileSync(path.join(dir, file), "utf8") : "See the package."}`;
      }).join("\n\n");
      response.setHeader("Content-Type", "text/plain; charset=utf-8");
      response.end(text);
    });
  },
});

export default defineConfig({
  root: here,
  // keybr's model file is bundled into the Worker as a data URL (apps/worker/src/keyData.ts)
  assetsInclude: ["**/*.data"],
  plugins: [devLicences(), react(), cloudflare({ configPath: path.join(root, "wrangler.jsonc"), persistState: { path: path.join(root, ".wrangler", "state") } })],
  server: { host: "127.0.0.1", port: 5173 },
  // the licence texts of the bundled libraries are published with the page, as their licences ask
  build: { sourcemap: false, license: { fileName: "third-party-licenses.txt" } },
});
