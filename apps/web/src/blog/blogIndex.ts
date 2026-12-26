// The blog's addresses, titles and descriptions, built from the private articles by the `typeguru-blog-index` plugin (../../blogIndex.ts).
// Small, so every page has it; the articles themselves (./content.ts) come with the blog page when it is opened.
import index from "virtual:typeguru-blog-index";
import { LANGUAGE_PREFIXES, type SiteLanguage } from "../seo/site";

type BlogIndexLanguage = {
  readonly title: string;
  readonly intro: string;
  readonly articles: readonly { readonly slug: string; readonly title: string; readonly description: string }[];
};
export type BlogIndex = Partial<Record<SiteLanguage, BlogIndexLanguage>>;

/** the blog, or null when this build has none */
export const blogIndex: BlogIndex | null = index;

/** whether this build has a blog (the articles are private content, see ./content.ts) */
export const hasBlog = blogIndex !== null;

export function blogPath(lang: SiteLanguage, slug = ""): string {
  return `${lang === "en" ? "" : `/${lang}`}/blog/${slug ? `${slug}/` : ""}`;
}

const BLOG_PATH = new RegExp(`^/(?:(${LANGUAGE_PREFIXES})/)?blog(?:/([a-z-]+))?/?$`);
export function parseBlogPath(path: string, content: Partial<Record<SiteLanguage, { readonly articles: readonly { readonly slug: string }[] }>> | null = blogIndex): { lang: SiteLanguage; slug: string } | null {
  const match = BLOG_PATH.exec(path);
  if (!match) return null;
  const lang = (match[1] ?? "en") as SiteLanguage;
  const slug = match[2] ?? "";
  const text = content?.[lang];
  if (!text) return null;
  return !slug || text.articles.some((article) => article.slug === slug) ? { lang, slug } : null;
}
