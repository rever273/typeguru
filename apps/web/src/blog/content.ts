// The blog's articles are not part of this repository: they live in the private content folder (private/blog, see README) and are
// built into typeguru.org. Without that folder there is no blog at all: no route, no footer link, no prerendered pages.
import type { SiteLanguage } from "../seo/site";
import type { BlogVisual } from "./visuals.ts";

export type { BlogVisual } from "./visuals.ts";

/** a heading and its paragraph */
export type BlogSection = readonly [heading: string, body: string];
export type BlogSource = { readonly href: string; readonly label: string };

/**
 * One block of a guide written as a sequence: a paragraph or a heading (text with [label](/path) links), a line to type, an interactive
 * figure with its captions (one per keyboard it can show), a single source link, or a small table.
 */
export type GuideBlock =
  | { readonly p: string }
  | { readonly h: string }
  | { readonly code: string }
  | { readonly visual: BlogVisual; readonly captions: readonly string[] }
  | { readonly source: BlogSource }
  | { readonly table: { readonly head: readonly string[]; readonly rows: readonly (readonly string[])[] } };

/** the "try it" box at the end of a guide: what to do, how to set up the keyboard guide, and where to practise */
export type BlogPractice = {
  readonly title: string;
  readonly text: readonly string[];
  readonly setupTitle: string;
  readonly setup: readonly string[];
  readonly cta: BlogSource;
};

export type BlogArticle = {
  readonly slug: string;
  readonly title: string;
  readonly description: string;
  /** the topic the list shows it under (BlogLanguage.topics) */
  readonly topic?: string;
  /** a picture for the list and the top of the article (a site path, 3:2), with its size */
  readonly image?: { readonly src: string; readonly width: number; readonly height: number };
  /** the icon of the article in the list, and one per section (a book when absent) */
  readonly icon?: string;
  readonly sectionIcons?: readonly string[];
  readonly sections: readonly BlogSection[];
  /** a guide written as blocks (instead of, or after, the sections) */
  readonly blocks?: readonly GuideBlock[];
  readonly practiceBox?: BlogPractice;
  /** false: no practice field (the article asks for nothing to type) */
  readonly pad?: false;
  /** related guides, shown under their own heading */
  readonly related?: readonly BlogSource[];
  /** the WPM calculator above the sections */
  readonly calculator?: boolean;
  /** more sections after the first ones, with a titled list of their sources */
  readonly more?: { readonly sections: readonly BlogSection[]; readonly icons?: readonly string[]; readonly sources: readonly BlogSource[] };
  /** single source links after the sections */
  readonly links?: readonly BlogSource[];
};

export type BlogTopic = { readonly id: string; readonly title: string; readonly intro: string; readonly icon?: string };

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
  /** the list's sections, in order; articles without a topic come last */
  readonly topics?: readonly BlogTopic[];
  readonly relatedTitle?: string;
  readonly articles: readonly BlogArticle[];
};

export type BlogContent = Partial<Record<SiteLanguage, BlogLanguage>>;

// a glob, not an import: a checkout without the private folder simply finds nothing
const found = import.meta.glob<{ blogContent: BlogContent }>("../../../../private/blog/index.ts", { eager: true });

/** the blog, or null when this build has none */
export const blogContent: BlogContent | null = Object.values(found)[0]?.blogContent ?? null;
