import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { typeGuruIcons } from "./icons.ts";
import { blogIndex } from "./blogIndex.ts";
import { siteContent } from "./siteContent.ts";
import { isHomePath, PLAIN_PAGES } from "./src/seo/site.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..", "..");
// Miniflare writes a trace of every request into .wrangler/state/v3/observability, a file that only grows (741 MB in a month). On a hard
// disk that made the next lesson wait about twice as long; X_LOCAL_OBSERVABILITY=true turns the traces on when they are needed
process.env.X_LOCAL_OBSERVABILITY ??= "false";
// the blog's addresses exist only with the private articles (src/blog/content.ts); the app itself answers an unknown article
const blogAddress = existsSync(path.join(root, "private", "blog", "index.ts")) ? /^\/(?:(?:ru|es|zh|hi|de|fr|pt)\/)?blog(?:\/[a-z-]+)?\/?$/ : null;
export const spaRoutes = ["/stats", "/top", "/chat", "/settings", "/login"];

// In development there are no generated HTML assets for these routes yet.
const devPages = (): Plugin => ({
  name: "typeguru-dev-pages",
  apply: "serve",
  enforce: "pre",
  configureServer(server) {
    server.middlewares.use(async (request, response, next) => {
      if (request.url?.startsWith("/") && (request.method === "GET" || request.method === "HEAD")) {
        const { pathname } = new URL(request.url, "http://localhost");
        // Keep browser navigation on the origin used by dev-vars, auth cookies and chat.
        if (request.headers.host === "localhost:5173" && (request.headers.accept ?? "").includes("text/html")
          && !pathname.startsWith("/api/") && !pathname.startsWith("/@") && !pathname.startsWith("/__")) {
          response.writeHead(302, { Location: "http://127.0.0.1:5173" + request.url });
          response.end();
          return;
        }
        const route = pathname.replace(/\/+$/, "");
        const known = pathname !== "/" && (isHomePath(pathname) || blogAddress?.test(pathname) || spaRoutes.includes(route) || PLAIN_PAGES.some((page) => page.path === route));
        // an unknown page address opened in a browser gets the app with status 404, as production does (404.html); API, Vite and file paths go on
        const missing = !known && pathname !== "/" && !pathname.startsWith("/api/") && !pathname.startsWith("/@") && !pathname.startsWith("/__") &&
          !/\.[a-z0-9]+$/i.test(pathname) && (request.headers.accept ?? "").includes("text/html");
        if (known || missing) {
          try {
            const template = readFileSync(path.join(here, "index.html"), "utf8");
            const html = await server.transformIndexHtml("/index.html", template, request.url);
            if (missing) response.statusCode = 404;
            response.setHeader("Content-Type", "text/html; charset=utf-8");
            response.end(request.method === "HEAD" ? undefined : html);
          } catch (error) {
            next(error);
          }
          return;
        }
      }
      next();
    });
  },
});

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
  plugins: [typeGuruIcons(), siteContent(), blogIndex(), devPages(), devLicences(), react(), cloudflare({ configPath: path.join(root, "wrangler.jsonc"), persistState: { path: path.join(root, ".wrangler", "state") } })],
  server: { host: "127.0.0.1", port: 5173 },
  // the licence texts of the bundled libraries are published with the page, as their licences ask
  build: { sourcemap: false, license: { fileName: "third-party-licenses.txt" } },
});
