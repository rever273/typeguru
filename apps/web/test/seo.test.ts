import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { resources } from "../src/i18n/allResources";
import { blogTitle, canonicalAddress, HOME_PATHS, homePage, isHomePath, pathLanguage, pagesWith, PERSONAL_PAGES, personalPage, PLAIN_PAGES, plainPage, type SiteLanguage } from "../src/seo/site";
import { blogContent } from "../src/blog/allContent";
import { blogPath, grossWpm, hasBlog, parseBlogPath } from "../src/pages/Blog";

const web = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const template = readFileSync(path.join(web, "index.html"), "utf8");
const languages = Object.keys(HOME_PATHS) as SiteLanguage[];
// the sitemap and the blog's articles are private content (private/, see README): checked only where it is present
const sitemapFile = path.join(web, "..", "..", "private", "public", "sitemap.xml");
const hasSitemap = existsSync(sitemapFile);
const SSC_GUIDE = "ssc-typing-practice";

describe("search pages", () => {
  it("reads the language from the home addresses only", () => {
    expect(["/ru", "/ru/", "/es/", "/zh/"].map(pathLanguage)).toEqual(["ru", "ru", "es", "zh"]);
    expect(["/", "/en/", "/ru/stats", "/stats"].map(pathLanguage)).toEqual([null, null, null, null]);
    expect(["/", "/zh/", "/top"].map(isHomePath)).toEqual([true, true, false]);
  });

  it("sends www and plain HTTP to the site's address, and nothing else", () => {
    const at = (href: string) => canonicalAddress(new URL(href));
    expect(at("https://www.typeguru.org/ru/?a=1")).toBe("https://typeguru.org/ru/?a=1");
    expect(at("http://typeguru.org/top")).toBe("https://typeguru.org/top");
    expect(["https://typeguru.org/", "http://127.0.0.1:5173/", "https://example.test/"].map(at)).toEqual([null, null, null]);
  });

  it.each(languages)("builds the %s home page with its own head, alternates and text", (lang) => {
    const texts = resources[lang].translation;
    const html = homePage(template, lang, texts);
    expect(html).toContain(`<link rel="canonical" href="https://typeguru.org${HOME_PATHS[lang]}" />`);
    expect(html.match(/hreflang=/g)).toHaveLength(languages.length + 1);
    expect(html).toContain(`<h1>${texts.about.title}</h1>`);
    const data = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/s.exec(html)![1]!) as { "@graph": Array<{ "@type": string; mainEntity?: unknown[] }> };
    expect(data["@graph"].find((x) => x["@type"] === "FAQPage")!.mainEntity).toHaveLength(6);
    expect(data["@graph"].some((x) => x["@type"] === "VideoGame")).toBe(true);
    // what a search result can show whole
    expect([...texts.meta.title].length).toBeLessThanOrEqual(65);
    expect([...texts.meta.description].length).toBeLessThanOrEqual(165);
  });

  it("gives the plain pages the site's own heads, and neutral ones where it has none", () => {
    const pages = pagesWith({ "/test": { title: "Own title", description: "Own text" } });
    expect(pages.map((page) => page.path)).toEqual(PLAIN_PAGES.map((page) => page.path));
    expect(pages.find((page) => page.path === "/test")).toEqual({ path: "/test", title: "Own title", description: "Own text" });
    expect(pages.find((page) => page.path === "/terms")!.title).toBe("Terms of use");
  });

  it("adds the site's name to a blog title only where it still fits into a search result", () => {
    expect(blogTitle("Home row typing")).toBe("Home row typing | TypeGuru");
    expect(blogTitle("a".repeat(54))).toHaveLength(65);
    expect(blogTitle("a".repeat(55))).toBe("a".repeat(55));
  });

  it("keeps personal pages out of search: noindex without a canonical link, and open to the crawler that has to read it", () => {
    const html = personalPage(template);
    expect(html).toContain('<meta name="robots" content="noindex" />');
    expect(html).not.toContain('rel="canonical"');
    const robots = readFileSync(path.join(web, "public", "robots.txt"), "utf8");
    for (const page of PERSONAL_PAGES) expect(robots).not.toContain(`Disallow: ${page}`);
  });

  it.skipIf(!hasSitemap)("builds the plain pages and lists every address in the sitemap", () => {
    const sitemap = readFileSync(sitemapFile, "utf8");
    for (const p of PLAIN_PAGES) {
      expect(plainPage(template, p.path, p.title, p.description)).toContain(`href="https://typeguru.org${p.path}"`);
      expect(sitemap).toContain(`<loc>https://typeguru.org${p.path}</loc>`);
    }
    for (const lang of languages) expect(sitemap).toContain(`<loc>https://typeguru.org${HOME_PATHS[lang]}</loc>`);
  });

  it.skipIf(!hasBlog || !hasSitemap)("gives each translated guide a linked, canonical address in the sitemap", () => {
    const sitemap = readFileSync(sitemapFile, "utf8");
    for (const lang of languages.filter((l) => blogContent![l])) {
      const html = homePage(template, lang, resources[lang].translation, "", lang);
      expect(html).toContain(`href="${blogPath(lang)}"`);
      for (const slug of ["", ...blogContent![lang]!.articles.map((article) => article.slug)]) {
        const address = blogPath(lang, slug);
        expect(sitemap).toContain(`<loc>https://typeguru.org${address}</loc>`);
        expect(parseBlogPath(address)).toEqual({ lang, slug });
      }
    }
  });

  it("has no blog at all without its private articles", () => {
    for (const lang of languages) {
      expect(homePage(template, lang, resources[lang].translation)).not.toContain("/blog/");
      expect(parseBlogPath(blogPath(lang), null)).toBeNull();
    }
  });

  it("calculates gross WPM and rejects invalid input", () => {
    expect(grossWpm("250", "60")).toBe(50);
    expect(grossWpm("100", "30")).toBe(40);
    expect(grossWpm("0", "30")).toBe(0);
    for (const [chars, seconds] of [["", "30"], ["5", "0"], ["-1", "10"], ["1", "Infinity"]]) expect(grossWpm(chars!, seconds!)).toBeNull();
  });

  it.skipIf(!hasBlog || !hasSitemap)("only routes the SSC article in Hindi", () => {
    const sitemap = readFileSync(sitemapFile, "utf8");
    const address = blogPath("hi", SSC_GUIDE);
    expect(parseBlogPath(address)).toEqual({ lang: "hi", slug: SSC_GUIDE });
    expect(sitemap).toContain(`<loc>https://typeguru.org${address}</loc>`);
    for (const lang of languages.filter((lang) => lang !== "hi")) {
      expect(parseBlogPath(blogPath(lang, SSC_GUIDE))).toBeNull();
    }
    expect(parseBlogPath(`/${SSC_GUIDE}`)).toBeNull();
  });
});
