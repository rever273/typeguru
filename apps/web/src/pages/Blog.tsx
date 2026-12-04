import { useState } from "react";
import { blog } from "../i18n/blog.ts";
import { typingResearch } from "../i18n/blog-research.ts";
import type { SiteLanguage } from "../seo/site";

export const BLOG_SLUGS = ["how-to-type-faster", "average-typing-speed", "wpm-calculator"] as const;
export const SSC_GUIDE = "ssc-typing-practice";
type ArticleSlug = (typeof blog)[SiteLanguage]["articles"][number]["slug"];
const BLOG_ICONS: Record<ArticleSlug, string> = {
  [SSC_GUIDE]: "pi-file",
  "how-to-type-faster": "pi-bolt",
  "average-typing-speed": "pi-chart-line",
  "wpm-calculator": "pi-calculator",
};
const SECTION_EMOJI: Record<ArticleSlug, readonly string[]> = {
  [SSC_GUIDE]: ["⌨️", "🎯", "📄", "📋"],
  "how-to-type-faster": ["🎯", "⌨️", "🔎", "📅", "🌱"],
  "average-typing-speed": ["🌍", "📊", "🔍", "📈"],
  "wpm-calculator": ["🧮", "🎯", "📈"],
};
export function blogPath(lang: SiteLanguage, slug = ""): string {
  return `${lang === "en" ? "" : `/${lang}`}/blog/${slug ? `${slug}/` : ""}`;
}
export function grossWpm(characters: string, seconds: string): number | null {
  const count = Number(characters), duration = Number(seconds);
  return characters !== "" && seconds !== "" && Number.isFinite(count) && Number.isFinite(duration) && count >= 0 && duration > 0 ? count / 5 / (duration / 60) : null;
}
export function parseBlogPath(path: string): { lang: SiteLanguage; slug: string } | null {
  const match = /^\/(?:(ru|es|zh|hi)\/)?blog(?:\/([a-z-]+))?\/?$/.exec(path);
  if (!match) return null;
  const lang = (match[1] ?? "en") as SiteLanguage;
  const slug = match[2] ?? "";
  return !slug || blog[lang].articles.some((article) => article.slug === slug) ? { lang, slug } : null;
}

export function Blog({ lang, slug }: { lang: SiteLanguage; slug: string }) {
  const text = blog[lang];
  const article = text.articles.find((item) => item.slug === slug);
  const [characters, setCharacters] = useState("");
  const [seconds, setSeconds] = useState("60");
  const speed = grossWpm(characters, seconds);
  return <section className="card blog-page">
    {!article ? <>
      <div className="blog-heading"><span className="blog-heading-icon"><i className="pi pi-book" aria-hidden="true" /></span><div><h1>{text.title}</h1><p>{text.intro}</p></div></div>
      <div className="blog-list">{text.articles.map((item) => <article key={item.slug}>
        <span className="blog-item-icon"><i className={`pi ${BLOG_ICONS[item.slug]}`} aria-hidden="true" /></span>
        <div className="blog-item-content"><h2><a href={blogPath(lang, item.slug)}>{item.title}</a></h2><p>{item.description}</p>
        <a className="blog-read" href={blogPath(lang, item.slug)}>{text.read} <i className="pi pi-arrow-right" aria-hidden="true" /></a></div>
      </article>)}</div>
    </> : <article>
      <p><a href={blogPath(lang)}>← {text.back}</a></p>
      <h1>{article.title}</h1><p className="blog-intro">{article.description}</p>
      {slug === "wpm-calculator" && <div className="blog-calculator" aria-label={text.calculator}>
        <label><span><i className="pi pi-hashtag" aria-hidden="true" /> {text.characters}</span><input type="number" min="0" step="1" inputMode="numeric" value={characters} onChange={(e) => setCharacters(e.target.value)} /></label>
        <label><span><i className="pi pi-clock" aria-hidden="true" /> {text.seconds}</span><input type="number" min="0.01" step="any" inputMode="decimal" value={seconds} onChange={(e) => setSeconds(e.target.value)} /></label>
        <p aria-live="polite"><i className="pi pi-chart-line" aria-hidden="true" /> {speed === null ? text.empty : `${text.result}: ${new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(speed)} WPM`}</p>
      </div>}
      {article.sections.map(([heading, body], index) => <section key={heading}><h2><span aria-hidden="true" className="blog-emoji">{SECTION_EMOJI[article.slug][index]}</span>{heading}</h2><p>{body}</p></section>)}
      {slug === "how-to-type-faster" && <>
        {typingResearch[lang].map(([heading, body], index) => <section key={heading}><h2><span aria-hidden="true" className="blog-emoji">{["🔤", "🎵", "🧩", "🔁", "📈"][index]}</span>{heading}</h2><p>{body}</p></section>)}
        <div className="blog-sources"><h2>📚 {text.source}</h2><ul>
          <li><a href="https://www.repository.cam.ac.uk/items/0d69838b-bde0-4471-b2de-bbfde542df78">Dhakal et al. (2018), Observations on Typing from 136 Million Keystrokes</a></li>
          <li><a href="https://pubmed.ncbi.nlm.nih.gov/42327284/">Motor automaticity in natural keyboard typing (2026, preprint)</a></li>
        </ul></div>
      </>}
      {slug === "average-typing-speed" && <p><a href="https://userinterfaces.aalto.fi/136Mkeystrokes/resources/chi-18-analysis.pdf">{text.source}: Dhakal et al., CHI 2018</a></p>}
      {lang === "hi" && slug === SSC_GUIDE && <p><a href="https://ssc.gov.in/api/attachment/uploads/masterData/NoticeBoards/Notice_of_adv_chsl_2025.pdf#page=19">{blog.hi.sscSource}</a></p>}
      <p><a className="btn btn-primary" href={lang === "en" ? "/" : `/${lang}/`}>{text.practice}</a></p>
    </article>}
  </section>;
}
