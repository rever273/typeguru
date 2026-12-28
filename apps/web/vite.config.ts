import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, mergeConfig, runnerImport, type Plugin } from "vite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import en from "./src/i18n/locales/en.ts";
import es from "./src/i18n/locales/es.ts";
import ru from "./src/i18n/locales/ru.ts";
import zh from "./src/i18n/locales/zh.ts";
import hi from "./src/i18n/locales/hi.ts";
import de from "./src/i18n/locales/de.ts";
import fr from "./src/i18n/locales/fr.ts";
import pt from "./src/i18n/locales/pt.ts";
import { TYPING_PROFILES } from "../../packages/contracts/src/typingProfiles.ts";
import { blogTitle, HOME_PATHS, homePage, HTML_LANG, PERSONAL_PAGES, personalPage, pagesWith, plainPage, type SiteLanguage } from "./src/seo/site.ts";
import { SearchPageInfo } from "./src/components/SearchPageInfo.tsx";
import { PracticeLoading } from "./src/components/PracticeLoading.tsx";
import devConfig, { spaRoutes } from "./vite.dev.config.ts";
import { blogIndex } from "./blogIndex.ts";
import { readSite, siteContent } from "./siteContent.ts";
import { NEUTRAL_TEXTS, withSiteTexts } from "./src/seo/siteTexts.ts";

const web = path.dirname(fileURLToPath(import.meta.url));
const privateDir = path.join(web, "..", "..", "private");

/** copies a file only when it changed, so a dev server is not reloaded for nothing */
function put(from: string, to: string): void {
  if (existsSync(to) && readFileSync(to).equals(readFileSync(from))) return;
  mkdirSync(path.dirname(to), { recursive: true });
  copyFileSync(from, to);
}

/**
 * The brand files and the files of the site's own domain (private/public) are private content (private/, its own repository): they are copied into public/ (git-ignored
 * there) when present. Without them the site gets neutral icons from brand-fallback/ and no llms.txt or sitemap.
 */
function syncPrivateFiles(): void {
  const brand = existsSync(path.join(privateDir, "brand")) ? path.join(privateDir, "brand") : path.join(web, "brand-fallback");
  const target = path.join(web, "public", "brand");
  const names = readdirSync(brand);
  for (const name of names) put(path.join(brand, name), path.join(target, name));
  if (existsSync(target)) for (const name of readdirSync(target)) if (!names.includes(name)) rmSync(path.join(target, name));
  // the books of the Test mode (private/books, made by private/scripts/books.ts): index.json and <lang>/<book>-<part>.json
  const books = path.join(privateDir, "books");
  const shelf = path.join(web, "public", "books");
  const jsonIn = (dir: string) => (existsSync(dir) ? (readdirSync(dir, { recursive: true }) as string[]).filter((name) => name.endsWith(".json")) : []);
  const parts = jsonIn(books);
  for (const name of parts) put(path.join(books, name), path.join(shelf, name));
  for (const name of jsonIn(shelf)) if (!parts.includes(name)) rmSync(path.join(shelf, name));
  // files of the site's own domain at the root of the site: llms.txt, sitemap.xml, the web app manifest, keys and catalogs for search engines
  const domain = path.join(privateDir, "public");
  const own = existsSync(domain) ? (readdirSync(domain, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => path.relative(domain, path.join(entry.parentPath, entry.name)))) : [];
  const root = path.join(web, "public");
  for (const name of own) put(path.join(domain, name), path.join(root, name));
  if (!own.includes("site.webmanifest")) put(path.join(web, "site-fallback", "site.webmanifest"), path.join(root, "site.webmanifest"));
  if (!own.length) for (const name of readdirSync(root)) if (name === ".well-known" || name === "sitemap.xml" || (name.endsWith(".txt") && name !== "robots.txt")) rmSync(path.join(root, name), { recursive: true });
}
syncPrivateFiles();

/** writes the pages a search engine reads: a home page per language and the legal pages with their own titles (see src/seo/site.ts) */
const searchPages = (): Plugin => ({
  name: "typeguru-search-pages",
  apply: "build",
  async writeBundle(options, bundle) {
    if (this.environment.name !== "client") return;
    // the files a page fetches right after the app (its language, its own page file): named in its head, so they download in parallel
    const preload = (...sources: string[]): string => {
      const files = new Set<string>();
      const visit = (name: string) => {
        const chunk = bundle[name];
        if (chunk?.type !== "chunk" || chunk.isEntry || files.has(name)) return;
        files.add(name);
        chunk.imports.forEach(visit);
      };
      // what the app's own head already names (its shared runtime) is not named twice
      const named = (name: string) => !template.includes(`/${name}"`);
      for (const source of sources) {
        // a file imported by several parts (a language also used by the blog) has no facade: it is found by the modules it holds
        const chunk = Object.values(bundle).find((c) => c.type === "chunk" && c.moduleIds.some((id) => id.replaceAll("\\", "/").endsWith(source)));
        if (chunk) visit(chunk.fileName);
      }
      return [...files].filter(named).map((name) => `<link rel="modulepreload" crossorigin href="/${name}" />`).join("");
    };
    const localeFile = (lang: SiteLanguage) => (lang === "en" ? [] : [`virtual:typeguru-locale/${lang}`]);
    const pageFile: Record<string, string> = { "/privacy": "src/pages/Legal.tsx", "/terms": "src/pages/Legal.tsx", "/test": "src/pages/TypingTest.tsx", "/top": "src/pages/Top.tsx", "/world": "src/world/WorldPage.tsx", "/licenses": "src/pages/Licenses.tsx" };
    // the blog page and its private articles go through Vite's own module runner: the articles are found with import.meta.glob
    const { module: blogPage } = await runnerImport<typeof import("./src/pages/Blog.tsx")>("./src/pages/Blog.tsx", { configFile: false, root: web, logLevel: "error", plugins: [siteContent(), blogIndex()] });
    const { Blog, blogPath, hasBlog, parseBlogPath } = blogPage;
    const { module: blogData } = await runnerImport<typeof import("./src/blog/allContent.ts")>("./src/blog/allContent.ts", { configFile: false, root: web, logLevel: "error" });
    const blog = blogData.blogContent ?? {};
    const out = options.dir!;
    const template = readFileSync(path.join(out, "index.html"), "utf8");
    const site = await readSite();
    const own = (lang: SiteLanguage) => site?.siteTexts[lang] ?? NEUTRAL_TEXTS;
    const texts = { en: withSiteTexts(en, own("en")), ru: withSiteTexts(ru, own("ru")), es: withSiteTexts(es, own("es")), zh: withSiteTexts(zh, own("zh")), hi: withSiteTexts(hi, own("hi")), de: withSiteTexts(de, own("de")), fr: withSiteTexts(fr, own("fr")), pt: withSiteTexts(pt, own("pt")) };
    for (const lang of Object.keys(HOME_PATHS) as SiteLanguage[]) {
      const dir = path.join(out, HOME_PATHS[lang]);
      mkdirSync(dir, { recursive: true });
      // the lesson a new visitor gets there: in the language of the page where we have it (Practice.tsx, offerPageLanguage)
      const typing = lang in TYPING_PROFILES ? (lang as keyof typeof TYPING_PROFILES) : "en";
      // a visitor from a search starts at the first lesson, which has no bar
      const practice = renderToStaticMarkup(createElement(PracticeLoading, { labels: texts[lang], keyCount: TYPING_PROFILES[typing].alphabet.length, bar: false, intro: true }));
      writeFileSync(path.join(dir, "index.html"), homePage(template, lang, texts[lang], practice, hasBlog && (blog[lang] ? lang : "en")).replace("</head>", `${preload(...localeFile(lang))}</head>`));
    }
    // privacy.html is served at /privacy
    for (const page of pagesWith(site?.pageTexts ?? {})) {
      let html = plainPage(template, page.path, page.title, page.description).replace("</head>", `${preload(...(pageFile[page.path] ? [pageFile[page.path]!] : []), ...(page.path === "/world" ? ["src/i18n/locales/world/en.ts"] : []))}</head>`);
      if (page.path === "/test" || page.path === "/world") {
        const info = renderToStaticMarkup(createElement(SearchPageInfo, { title: page.path === "/test" ? en.test.title : en.nav.world, description: page.path === "/test" ? texts.en.test.about : texts.en.about.a6, linkText: en.nav.practice }));
        // the test page has its text in the footer, as App.tsx places it; TypeWorld keeps it under the game
        html = html.replace('<div id="root"></div>', page.path === "/test" ? `<div id="root"><main class="shell"></main><footer class="site-footer">${info}</footer></div>` : `<div id="root"><main class="shell">${info}</main></div>`);
      }
      writeFileSync(path.join(out, `${page.path.slice(1)}.html`), html);
    }
    // Explicit SPA routes remain available when unknown paths return a genuine 404.
    for (const route of spaRoutes) {
      const file = path.join(out, `${route.slice(1)}.html`);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, PERSONAL_PAGES.includes(route) ? personalPage(template) : template);
    }
    writeFileSync(path.join(out, "404.html"), template);
    for (const lang of Object.keys(HOME_PATHS) as SiteLanguage[]) {
      const text = blog[lang];
      if (!text) continue;
      for (const slug of ["", ...text.articles.map((item) => item.slug)]) {
        const address = blogPath(lang, slug);
        const article = text.articles.find((item) => item.slug === slug);
        const title = blogTitle(article?.title ?? text.title);
        const description = article?.description ?? text.intro;
        const translations = (Object.keys(HOME_PATHS) as SiteLanguage[]).filter((l) => parseBlogPath(blogPath(l, slug), blog));
        const alternates = translations.length > 1 ? translations.map((l) => `<link rel="alternate" hreflang="${l}" href="https://typeguru.org${blogPath(l, slug)}" />`).join("") + `<link rel="alternate" hreflang="x-default" href="https://typeguru.org${blogPath("en", slug)}" />` : "";
        const image = article?.image ? `https://typeguru.org${article.image.src}` : null;
        const schema = article ? `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "Article", headline: article.title, description, inLanguage: lang, mainEntityOfPage: `https://typeguru.org${address}`, ...(image ? { image } : {}), author: { "@type": "Organization", name: "TypeGuru", url: "https://typeguru.org/" } }).replaceAll("<", "\\u003c")}</script>` : "";
        const body = renderToStaticMarkup(createElement(Blog, { lang, slug, content: blog }));
        let page = plainPage(template, address, title, description);
        if (image) page = page.replace(/<meta property="og:image" content="[^"]*" \/>/, `<meta property="og:image" content="${image}" />`).replace(/<meta name="twitter:image" content="[^"]*" \/>/, `<meta name="twitter:image" content="${image}" />`);
        const html = page.replace(/<html lang="[^"]*">/, `<html lang="${HTML_LANG[lang]}">`).replace("</head>", `${alternates}${schema}${preload("src/pages/Blog.tsx", `virtual:typeguru-blog/${lang}`, ...localeFile(lang))}</head>`).replace('<div id="root"></div>', `<div id="root"><main class="shell">${body}</main></div>`);
        const dir = path.join(out, address);
        mkdirSync(dir, { recursive: true });
        writeFileSync(path.join(dir, "index.html"), html);
      }
    }
    // a picture is published only with its article: one drawn ahead for an unpublished guide stays out of the build
    const shownPictures = new Set(Object.values(blog).flatMap((text) => text!.articles.flatMap((article) => (article.image ? [path.basename(article.image.src.split("?")[0]!)] : []))));
    const media = path.join(out, "media", "blog");
    if (existsSync(media)) for (const name of readdirSync(media)) if (!shownPictures.has(name)) rmSync(path.join(media, name));
  },
});

export default defineConfig(mergeConfig(devConfig, { plugins: [searchPages()] }));
