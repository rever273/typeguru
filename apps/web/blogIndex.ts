import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runnerImport, type Plugin } from "vite";
import en from "./src/i18n/locales/en.ts";
import es from "./src/i18n/locales/es.ts";
import ru from "./src/i18n/locales/ru.ts";
import zh from "./src/i18n/locales/zh.ts";
import hi from "./src/i18n/locales/hi.ts";
import de from "./src/i18n/locales/de.ts";
import fr from "./src/i18n/locales/fr.ts";
import pt from "./src/i18n/locales/pt.ts";

const web = path.dirname(fileURLToPath(import.meta.url));
const blogDir = path.join(web, "..", "..", "private", "blog");
const ID = "virtual:typeguru-blog-index";
const UI_ID = "virtual:typeguru-blog-ui";
const LOCALES = { en, ru, es, zh, hi, de, fr, pt };

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const file = path.join(dir, name);
    return statSync(file).isDirectory() ? files(file) : [file];
  });

type BlogText = { title: string; intro: string; articles: { slug: string; title: string; description: string; image?: { src: string } }[] };
const LANGUAGE_PREFIX = "virtual:typeguru-blog/";

/**
 * The blog, built from the private articles (private/blog/index.ts) into small modules, so a page fetches only what it shows:
 * - `virtual:typeguru-blog-index`: the addresses, titles and descriptions of every language (src/blog/blogIndex.ts). The app needs them on
 *   every page (routing, the tab title, the footer link).
 * - `virtual:typeguru-blog/<lang>`: one language's whole blog (src/blog/content.ts), fetched when a page of that language's blog opens.
 *   A new article or language in private/blog reaches these by itself.
 * - `virtual:typeguru-blog-ui`: the blog's interface texts and the layout names its figures show (src/blog/BlogVisuals.tsx).
 * Without the private blog folder the index and every language are null.
 */
export const blogIndex = (): Plugin => {
  let content: Promise<Record<string, BlogText> | null> | null = null;
  const read = () =>
    (content ??= existsSync(path.join(blogDir, "index.ts"))
      ? runnerImport<{ blogContent: Record<string, BlogText> }>(path.join(blogDir, "index.ts"), { configFile: false, root: web, logLevel: "error" }).then((m) => m.module.blogContent)
      : Promise.resolve(null));
  return {
    name: "typeguru-blog-index",
    // Only the published article list can put an illustration in the public directory.
    async configResolved(config) {
      if (!config.configFile || !config.publicDir || path.resolve(config.publicDir) !== path.join(web, "public")) return;
      const media = path.join(web, "public", "media", "blog");
      const shown = new Set<string>();
      for (const text of Object.values((await read()) ?? {})) {
        for (const { slug, image } of text.articles) {
          if (image && /^[a-z-]+$/.test(slug)) shown.add(slug + ".webp");
        }
      }
      if (shown.size) mkdirSync(media, { recursive: true });
      if (existsSync(media)) for (const name of readdirSync(media)) if (name.endsWith(".webp") && !shown.has(name)) rmSync(path.join(media, name));
      for (const name of shown) copyFileSync(path.join(blogDir, "images", name), path.join(media, name));
    },
    resolveId: (id) => (id === ID || id === UI_ID || id.startsWith(LANGUAGE_PREFIX) ? "\0" + id : undefined),
    // an edited article is read again
    watchChange(id) {
      if (path.resolve(id).startsWith(blogDir)) content = null;
    },
    async load(id) {
      if (id === "\0" + UI_ID) {
        for (const lang of Object.keys(LOCALES)) this.addWatchFile(path.join(web, "src", "i18n", "locales", `${lang}.ts`));
        const ui = Object.fromEntries(
          Object.entries(LOCALES).map(([lang, texts]) => [
            lang,
            { ui: texts.blogUi, layouts: Object.fromEntries(Object.entries(texts.settings).filter(([key]) => key.startsWith("layout_"))) },
          ]),
        );
        return `export default ${JSON.stringify(ui)};`;
      }
      if (id !== "\0" + ID && !id.startsWith("\0" + LANGUAGE_PREFIX)) return;
      if (existsSync(blogDir)) for (const file of files(blogDir)) this.addWatchFile(file);
      const blog = await read();
      if (id.startsWith("\0" + LANGUAGE_PREFIX)) return `export default ${JSON.stringify(blog?.[id.slice(LANGUAGE_PREFIX.length + 1)] ?? null)};`;
      if (!blog) return "export default null;";
      const index = Object.fromEntries(
        Object.entries(blog).map(([lang, text]) => [
          lang,
          { title: text.title, intro: text.intro, articles: text.articles.map(({ slug, title, description }) => ({ slug, title, description })) },
        ]),
      );
      return `export default ${JSON.stringify(index)};`;
    },
  };
};
