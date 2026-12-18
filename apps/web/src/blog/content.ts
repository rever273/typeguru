// The blog's articles are not part of this repository: they live in the private content folder (private/blog, see README) and are
// built into typeguru.org. Without that folder there is no blog at all: no route, no footer link, no prerendered pages.
import type { SiteLanguage } from "../seo/site";

/** a heading and its paragraph */
export type BlogSection = readonly [heading: string, body: string];
export type BlogSource = { readonly href: string; readonly label: string };

export type BlogArticle = {
  readonly slug: string;
  readonly title: string;
  readonly description: string;
  /** the icon of the article in the list, and one per section (a book when absent) */
  readonly icon?: string;
  readonly sectionIcons?: readonly string[];
  readonly sections: readonly BlogSection[];
  /** the WPM calculator above the sections */
  readonly calculator?: boolean;
  /** more sections after the first ones, with a titled list of their sources */
  readonly more?: { readonly sections: readonly BlogSection[]; readonly icons?: readonly string[]; readonly sources: readonly BlogSource[] };
  /** single source links after the sections */
  readonly links?: readonly BlogSource[];
};

/** one language of the blog: the list page's texts, the calculator's labels and the articles */
export type BlogLanguage = {
  readonly title: string;
  readonly intro: string;
  readonly back: string;
  readonly practice: string;
  readonly calculator: string;
  readonly characters: string;
  readonly seconds: string;
  readonly result: string;
  readonly empty: string;
  readonly source: string;
  readonly read: string;
  readonly articles: readonly BlogArticle[];
};

export type BlogContent = Partial<Record<SiteLanguage, BlogLanguage>>;

// a glob, not an import: a checkout without the private folder simply finds nothing
const found = import.meta.glob<{ blogContent: BlogContent }>("../../../../private/blog/index.ts", { eager: true });

/** the blog, or null when this build has none */
export const blogContent: BlogContent | null = Object.values(found)[0]?.blogContent ?? null;
