import { useState } from "react";
import { blogContent, type BlogContent } from "../blog/content.ts";
import type { SiteLanguage } from "../seo/site";

function GuideSection({ section: [heading, body], icon = "pi-book-open" }: { section: readonly [string, string]; icon?: string }) {
  return <section><h2><i aria-hidden="true" className={`pi ${icon}`} />{heading}</h2><p>{body}</p></section>;
}
export function blogPath(lang: SiteLanguage, slug = ""): string {
  return `${lang === "en" ? "" : `/${lang}`}/blog/${slug ? `${slug}/` : ""}`;
}
export function grossWpm(characters: string, seconds: string): number | null {
  const count = Number(characters), duration = Number(seconds);
  return characters !== "" && seconds !== "" && Number.isFinite(count) && Number.isFinite(duration) && count >= 0 && duration > 0 ? count / 5 / (duration / 60) : null;
}
/** whether this build has a blog (the articles are private content, see src/blog/content.ts) */
export const hasBlog = blogContent !== null;
export function parseBlogPath(path: string, content: BlogContent | null = blogContent): { lang: SiteLanguage; slug: string } | null {
  const match = /^\/(?:(ru|es|zh|hi)\/)?blog(?:\/([a-z-]+))?\/?$/.exec(path);
  if (!match) return null;
  const lang = (match[1] ?? "en") as SiteLanguage;
  const slug = match[2] ?? "";
  const text = content?.[lang];
  if (!text) return null;
  return !slug || text.articles.some((article) => article.slug === slug) ? { lang, slug } : null;
}

export function Blog({ lang, slug, content = blogContent }: { lang: SiteLanguage; slug: string; content?: BlogContent | null }) {
  const [characters, setCharacters] = useState("");
  const [seconds, setSeconds] = useState("60");
  const text = content?.[lang];
  if (!text) return null;
  const article = text.articles.find((item) => item.slug === slug);
  const speed = grossWpm(characters, seconds);
  return <section className="blog-page">
    {!article ? <>
      <header className="blog-heading"><h1>{text.title}</h1><p>{text.intro}</p></header>
      <div className="blog-list">{text.articles.map((item) => <article key={item.slug}>
        <i className={`pi ${item.icon ?? "pi-book-open"} blog-item-icon`} aria-hidden="true" />
        <h2><a href={blogPath(lang, item.slug)}>{item.title}</a></h2>
        <p>{item.description}</p>
        <span className="blog-read" aria-hidden="true">{text.read} <i className="pi pi-arrow-right" /></span>
      </article>)}</div>
    </> : <article>
      <p><a href={blogPath(lang)}><i className="pi pi-arrow-left" aria-hidden="true" /> {text.back}</a></p>
      <h1>{article.title}</h1><p className="blog-intro">{article.description}</p>
      {article.calculator && <div className="blog-calculator" aria-label={text.calculator}>
        <label><span><i className="pi pi-hashtag" aria-hidden="true" /> {text.characters}</span><input type="number" min="0" step="1" inputMode="numeric" value={characters} onChange={(e) => setCharacters(e.target.value)} /></label>
        <label><span><i className="pi pi-clock" aria-hidden="true" /> {text.seconds}</span><input type="number" min="0.01" step="any" inputMode="decimal" value={seconds} onChange={(e) => setSeconds(e.target.value)} /></label>
        <p aria-live="polite"><i className="pi pi-chart-line" aria-hidden="true" /> {speed === null ? text.empty : `${text.result}: ${new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(speed)} WPM`}</p>
      </div>}
      {article.sections.map((section, index) => <GuideSection key={section[0]} section={section} icon={article.sectionIcons?.[index]} />)}
      {article.more && <>
        {article.more.sections.map((section, index) => <GuideSection key={section[0]} section={section} icon={article.more?.icons?.[index]} />)}
        <div className="blog-sources"><h2><i className="pi pi-library" aria-hidden="true" />{text.source}</h2><ul>
          {article.more.sources.map((source) => <li key={source.href}><a href={source.href}>{source.label}</a></li>)}
        </ul></div>
      </>}
      {article.links?.map((link) => <p key={link.href}><a href={link.href}>{link.label}</a></p>)}
      <p><a className="btn btn-primary" href={lang === "en" ? "/" : `/${lang}/`}>{text.practice}</a></p>
    </article>}
  </section>;
}
