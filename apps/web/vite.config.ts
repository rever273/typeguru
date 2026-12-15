import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { typeGuruIcons } from "./icons.ts";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import en from "./src/i18n/locales/en.ts";
import es from "./src/i18n/locales/es.ts";
import ru from "./src/i18n/locales/ru.ts";
import zh from "./src/i18n/locales/zh.ts";
import hi from "./src/i18n/locales/hi.ts";
import { HOME_PATHS, homePage, isHomePath, PLAIN_PAGES, plainPage, type SiteLanguage } from "./src/seo/site.ts";
import { blog } from "./src/i18n/blog.ts";
import { Blog, blogPath, parseBlogPath } from "./src/pages/Blog.tsx";
import { SearchPageInfo } from "./src/components/SearchPageInfo.tsx";
import { PracticeLoading } from "./src/components/PracticeLoading.tsx";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..", "..");
const spaRoutes = ["/stats", "/top", "/chat", "/settings", "/login", "/admin/acquisition"];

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
        const known = pathname !== "/" && (isHomePath(pathname) || parseBlogPath(pathname) || spaRoutes.includes(route) || PLAIN_PAGES.some((page) => page.path === route));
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

/** writes the pages a search engine reads: a home page per language and the legal pages with their own titles (see src/seo/site.ts) */
const searchPages = (): Plugin => ({
  name: "typeguru-search-pages",
  apply: "build",
  writeBundle(options) {
    if (this.environment.name !== "client") return;
    const out = options.dir!;
    const template = readFileSync(path.join(out, "index.html"), "utf8");
    const texts = { en, ru, es, zh, hi };
    for (const lang of Object.keys(HOME_PATHS) as SiteLanguage[]) {
      const dir = path.join(out, HOME_PATHS[lang]);
      mkdirSync(dir, { recursive: true });
      const layout = lang === "ru" ? "ru" : "en";
      // a visitor from a search starts at the first lesson, which has no bar
      const practice = renderToStaticMarkup(createElement(PracticeLoading, { labels: texts[lang], keyCount: layout === "ru" ? 32 : 26, bar: false }));
      writeFileSync(path.join(dir, "index.html"), homePage(template, lang, texts[lang], practice));
    }
    // privacy.html is served at /privacy
    for (const page of PLAIN_PAGES) {
      let html = plainPage(template, page.path, page.title, page.description);
      if (page.path === "/test" || page.path === "/world") {
        const info = renderToStaticMarkup(createElement(SearchPageInfo, { title: page.path === "/test" ? en.test.title : en.nav.world, description: page.path === "/test" ? en.test.about : en.about.a6, linkText: en.nav.practice }));
        // the test page has its text in the footer, as App.tsx places it; TypeWorld keeps it under the game
        html = html.replace('<div id="root"></div>', page.path === "/test" ? `<div id="root"><main class="shell"></main><footer class="site-footer">${info}</footer></div>` : `<div id="root"><main class="shell">${info}</main></div>`);
      }
      writeFileSync(path.join(out, `${page.path.slice(1)}.html`), html);
    }
    // Explicit SPA routes remain available when unknown paths return a genuine 404.
    for (const route of spaRoutes) {
      const file = path.join(out, `${route.slice(1)}.html`);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, template);
    }
    writeFileSync(path.join(out, "404.html"), template);
    for (const lang of Object.keys(HOME_PATHS) as SiteLanguage[]) {
      for (const slug of ["", ...blog[lang].articles.map((item) => item.slug)]) {
        const address = blogPath(lang, slug);
        const article = blog[lang].articles.find((item) => item.slug === slug);
        const title = `${article?.title ?? blog[lang].title} | TypeGuru`;
        const description = article?.description ?? blog[lang].intro;
        const translations = (Object.keys(HOME_PATHS) as SiteLanguage[]).filter((l) => parseBlogPath(blogPath(l, slug)));
        const alternates = translations.length > 1 ? translations.map((l) => `<link rel="alternate" hreflang="${l}" href="https://typeguru.org${blogPath(l, slug)}" />`).join("") + `<link rel="alternate" hreflang="x-default" href="https://typeguru.org${blogPath("en", slug)}" />` : "";
        const schema = article ? `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "Article", headline: article.title, description, inLanguage: lang, mainEntityOfPage: `https://typeguru.org${address}`, author: { "@type": "Organization", name: "TypeGuru", url: "https://typeguru.org/" } }).replaceAll("<", "\\u003c")}</script>` : "";
        const body = renderToStaticMarkup(createElement(Blog, { lang, slug }));
        const html = plainPage(template, address, title, description).replace(/<html lang="[^"]*">/, `<html lang="${lang === "zh" ? "zh-CN" : lang}">`).replace("</head>", `${alternates}${schema}</head>`).replace('<div id="root"></div>', `<div id="root"><main class="shell">${body}</main></div>`);
        const dir = path.join(out, address);
        mkdirSync(dir, { recursive: true });
        writeFileSync(path.join(dir, "index.html"), html);
      }
    }
  },
});

export default defineConfig({
  root: here,
  // model file is bundled into the Worker as a data URL (apps/worker/src/keyData.ts)
  assetsInclude: ["**/*.data"],
  plugins: [typeGuruIcons(), devPages(), searchPages(), devLicences(), react(), cloudflare({ configPath: path.join(root, "wrangler.jsonc"), persistState: { path: path.join(root, ".wrangler", "state") } })],
  server: { host: "127.0.0.1", port: 5173 },
  // the licence texts of the bundled libraries are published with the page, as their licences ask
  build: { sourcemap: false, license: { fileName: "third-party-licenses.txt" } },
});
