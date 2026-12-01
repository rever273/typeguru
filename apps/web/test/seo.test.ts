import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { resources } from "../src/i18n";
import { canonicalAddress, HOME_PATHS, homePage, isHomePath, pathLanguage, PLAIN_PAGES, plainPage, type SiteLanguage } from "../src/seo/site";

const web = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const template = readFileSync(path.join(web, "index.html"), "utf8");
const languages = Object.keys(HOME_PATHS) as SiteLanguage[];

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

  it("builds the plain pages and lists every address in the sitemap", () => {
    const sitemap = readFileSync(path.join(web, "public", "sitemap.xml"), "utf8");
    for (const p of PLAIN_PAGES) {
      expect(plainPage(template, p.path, p.title, p.description)).toContain(`href="https://typeguru.org${p.path}"`);
      expect(sitemap).toContain(`<loc>https://typeguru.org${p.path}</loc>`);
    }
    for (const lang of languages) expect(sitemap).toContain(`<loc>https://typeguru.org${HOME_PATHS[lang]}</loc>`);
  });
});
