// The blog's articles are not part of this repository: they live in the private content folder (private/blog, see README) and are
// built into typeguru.org. Without that folder there is no blog at all: no route, no footer link, no prerendered pages.
import type { SiteLanguage } from "../seo/site";
import type { BlogVisual } from "./visuals.ts";

export type { BlogVisual } from "./visuals.ts";

export type BlogLink = { readonly href: string; readonly label: string };

/** One block of an article. Text may have [label](/path) links and **strong** words. */
export type BlogBlock =
  | { readonly p: string }
  | { readonly h: string; readonly icon?: string }
  | { readonly h3: string }
  | { readonly list: readonly string[]; readonly ordered?: boolean }
  | { readonly table: { readonly head: readonly string[]; readonly rows: readonly (readonly string[])[] } }
  /** texts to type with the speed and accuracy at the end; `minutes` for a timed test */
  | { readonly drill: readonly string[]; readonly minutes?: number }
  /** an empty field for a free exercise */
  | { readonly free: true }
  /** a plan or a sample that is not typed, line by line as it is */
  | { readonly plain: string }
  | { readonly visual: BlogVisual; readonly captions: readonly string[] }
  | { readonly button: BlogLink };

export type BlogArticle = {
  readonly slug: string;
  readonly title: string;
  readonly description: string;
  /** the topic the list shows it under (BlogLanguage.topics) */
  readonly topic?: string;
  /** a picture for the list and the top of the article (a site path, 3:2), with its size */
  readonly image?: { readonly src: string; readonly width: number; readonly height: number };
  readonly blocks: readonly BlogBlock[];
  /** the WPM calculator above the text */
  readonly calculator?: boolean;
  /** the way from the article into the site, at its end */
  readonly cta: { readonly title: string; readonly text: readonly string[]; readonly button: BlogLink };
  readonly related?: readonly BlogLink[];
};

export type BlogTopic = { readonly id: string; readonly title: string; readonly intro: string; readonly icon?: string; /** a block of TypeWorld (/blocks/<block>.webp) and its colour */ readonly block?: string; readonly color?: string };

/** one language of the blog: the list page's texts, the calculator's labels and the articles */
export type BlogLanguage = {
  readonly title: string;
  readonly intro: string;
  readonly back: string;
  readonly calculator: string;
  readonly characters: string;
  readonly seconds: string;
  readonly result: string;
  readonly empty: string;
  readonly read: string;
  /** the list's sections, in order; articles without a topic come last */
  readonly topics?: readonly BlogTopic[];
  readonly relatedTitle?: string;
  readonly articles: readonly BlogArticle[];
};

export type BlogContent = Partial<Record<SiteLanguage, BlogLanguage>>;

/**
 * Each language of the blog is its own file (`virtual:typeguru-blog/<lang>`, built from private/blog by ../../blogIndex.ts), fetched when a
 * page of that language's blog opens: main.tsx fetches it before the first render, so a prerendered article is replaced without a flash.
 * Tests and the prerender read every language at once from ./allContent.ts.
 */
const LOADERS: Partial<Record<SiteLanguage, () => Promise<{ default: BlogLanguage | null }>>> = {
  en: () => import("virtual:typeguru-blog/en"),
  ru: () => import("virtual:typeguru-blog/ru"),
  es: () => import("virtual:typeguru-blog/es"),
  zh: () => import("virtual:typeguru-blog/zh"),
  hi: () => import("virtual:typeguru-blog/hi"),
  de: () => import("virtual:typeguru-blog/de"),
  fr: () => import("virtual:typeguru-blog/fr"),
  pt: () => import("virtual:typeguru-blog/pt"),
};
const loaded: Partial<Record<SiteLanguage, BlogLanguage | null>> = {};
const pending = new Map<SiteLanguage, Promise<BlogLanguage | null>>();

/** fetches one language of the blog once (null: this build has no blog in that language) */
export function loadBlogLanguage(lang: SiteLanguage): Promise<BlogLanguage | null> {
  let promise = pending.get(lang);
  if (!promise) {
    promise = (LOADERS[lang]?.() ?? Promise.resolve({ default: null })).then(
      (m) => (loaded[lang] = m.default),
      (error: unknown) => {
        pending.delete(lang);
        throw error;
      },
    );
    pending.set(lang, promise);
  }
  return promise;
}

/** the language if it has arrived (undefined: not yet) */
export const loadedBlogLanguage = (lang: SiteLanguage): BlogLanguage | null | undefined => (lang in loaded ? loaded[lang] : undefined);
