/**
 * The texts for people who come from a search: title and description of the page, the About section, the heads of the plain pages. Those of
 * typeguru.org are private content (private/site/texts.ts, in every language); these neutral English ones stand in a build without them.
 */
export interface SiteTexts {
  meta: { title: string; description: string };
  about: Record<"title" | "intro" | "howTitle" | "how1" | "how2" | "how3" | "featuresTitle" | "f1" | "f2" | "f3" | "f4" | "f5" | "f6" | "faqTitle" | "q1" | "a1" | "q2" | "a2" | "q3" | "a3" | "q4" | "a4" | "q5" | "a5" | "q6" | "a6", string>;
  test: { about: string };
}
export type PageHeads = Record<string, { title: string; description: string }>;

export const NEUTRAL_TEXTS: SiteTexts = {
  meta: { title: "Typing trainer", description: "A free, open-source typing trainer." },
  about: {
    title: "About this typing trainer",
    intro: "A free, open-source trainer for typing without looking at the keyboard.",
    howTitle: "How lessons work",
    how1: "A lesson is a short text made of the letters that are open.",
    how2: "The drawn keyboard shows the next key and its finger.",
    how3: "A new letter opens when the open ones are fast and accurate enough.",
    featuresTitle: "What is here",
    f1: "Lessons in several languages and layouts",
    f2: "Speed and accuracy of every key",
    f3: "Own goals and lesson settings",
    f4: "Levels and leaderboards",
    f5: "Practice without an account",
    f6: "A shared 3D world built with points from lessons",
    faqTitle: "Questions",
    q1: "What is touch typing?",
    a1: "Typing with all fingers without looking at the keys.",
    q2: "How often should I practise?",
    a2: "Short lessons on most days work well.",
    q3: "Does it cost anything?",
    a3: "No.",
    q4: "Do I need an account?",
    a4: "No. An account keeps the progress across devices.",
    q5: "What comes first, speed or accuracy?",
    a5: "Accuracy; speed follows.",
    q6: "What is TypeWorld?",
    a6: "A shared 3D world where points from lessons become blocks.",
  },
  test: { about: "Type a short text and see your speed and accuracy." },
};

/** the interface texts of a language with its search texts in them */
export function withSiteTexts<T extends { test: object }>(texts: T, site: SiteTexts) {
  return { ...texts, meta: site.meta, about: site.about, test: { ...texts.test, ...site.test } };
}
