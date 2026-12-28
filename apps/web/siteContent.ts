import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runnerImport, type Plugin } from "vite";
import { withSharedWorldTexts } from "./src/i18n/sharedWorldTexts.ts";
import { NEUTRAL_TEXTS, withSiteTexts, type PageHeads, type SiteTexts } from "./src/seo/siteTexts.ts";

const web = path.dirname(fileURLToPath(import.meta.url));
const siteDir = path.join(web, "..", "..", "private", "site");
const file = path.join(siteDir, "texts.ts");
const LOCALE = "virtual:typeguru-locale/";
const PAGES = "virtual:typeguru-page-heads";

interface Site {
  siteTexts: Record<string, SiteTexts>;
  pageTexts: PageHeads;
  indexHead: Record<"title" | "description" | "shareTitle" | "shareDescription" | "extra", string>;
}

/** the private search texts of typeguru.org, or null without the private folder */
export async function readSite(): Promise<Site | null> {
  if (!existsSync(file)) return null;
  return (await runnerImport<Site>(file, { configFile: false, root: web, logLevel: "error" })).module;
}

/**
 * The site's own texts put into the app:
 * - `virtual:typeguru-locale/<lang>`: the interface texts of a language (src/i18n/locales) with its search texts, one file to fetch; of the
 *   TypeWorld texts only those other pages show (src/i18n/sharedWorldTexts.ts);
 * - `virtual:typeguru-page-heads`: titles and descriptions of the plain pages;
 * - the head of index.html, whose own texts are neutral.
 */
export const siteContent = (): Plugin => {
  let site: ReturnType<typeof readSite> | null = null;
  return {
    name: "typeguru-site-content",
    resolveId: (id) => (id === PAGES || id.startsWith(LOCALE) ? "\0" + id : undefined),
    watchChange(id) {
      if (path.resolve(id).startsWith(siteDir)) site = null;
    },
    transformIndexHtml: {
      order: "pre",
      async handler(html) {
        const own = (await (site ??= readSite()))?.indexHead;
        if (!own) return html;
        const content = (pattern: RegExp, value: string) => (html = html.replace(pattern, (_all, start: string) => `${start}${value}"`));
        html = html.replace(/<title>[^<]*<\/title>/, () => `<title>${own.title}</title>`);
        content(/(name="description" content=")[^"]*"/, own.description);
        content(/((?:property="og|name="twitter):title" content=")[^"]*"/g, own.shareTitle);
        content(/((?:property="og|name="twitter):description" content=")[^"]*"/g, own.shareDescription);
        return html.replace('    <link rel="canonical"', () => `${own.extra}    <link rel="canonical"`);
      },
    },
    async load(id) {
      if (id !== "\0" + PAGES && !id.startsWith("\0" + LOCALE)) return;
      if (existsSync(siteDir)) for (const name of readdirSync(siteDir)) this.addWatchFile(path.join(siteDir, name));
      const own = await (site ??= readSite());
      if (id === "\0" + PAGES) return `export default ${JSON.stringify(own?.pageTexts ?? {})};`;
      const lang = id.slice(LOCALE.length + 1);
      const { module, dependencies } = await runnerImport<typeof import("./src/i18n/locales/en.ts")>(path.join(web, "src", "i18n", "locales", `${lang}.ts`), { configFile: false, root: web, logLevel: "error" });
      for (const name of dependencies) this.addWatchFile(path.resolve(web, name));
      return `export default ${JSON.stringify(withSiteTexts(withSharedWorldTexts(module.default), own?.siteTexts[lang] ?? NEUTRAL_TEXTS))};`;
    },
  };
};
