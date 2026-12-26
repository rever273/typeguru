import { use, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { loadBlogLanguage, loadedBlogLanguage, type BlogArticle, type BlogBlock, type BlogContent, type BlogLanguage } from "../blog/content.ts";
import { BlogFigure, blogUi, TypePad } from "../blog/BlogVisuals";
import { BlogTower, rowId } from "../blog/BlogTower";
import { Drill } from "../blog/Drill";
import type { SiteLanguage } from "../seo/site";
import { blogPath, hasBlog, parseBlogPath } from "../blog/blogIndex";

export { blogPath, hasBlog, parseBlogPath };

export function grossWpm(characters: string, seconds: string): number | null {
  const count = Number(characters), duration = Number(seconds);
  return characters !== "" && seconds !== "" && Number.isFinite(count) && Number.isFinite(duration) && count >= 0 && duration > 0 ? count / 5 / (duration / 60) : null;
}
/** text with [label](/path) links and **strong** words, the only markup of a paragraph */
export function richText(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(/\[([^\]]+)\]\(([^)\s]+)\)|\*\*(.+?)\*\*/g)) {
    parts.push(text.slice(last, match.index));
    parts.push(match[3] ? <strong key={match.index}>{match[3]}</strong> : <a key={match.index} href={match[2]}>{match[1]}</a>);
    last = match.index! + match[0].length;
  }
  parts.push(text.slice(last));
  return parts;
}

// the icons the private articles use, named here because the build keeps only icons named in src: pi-finger-tap pi-speedometer
// pi-keyboard-layout pi-compare pi-calculator pi-clipboard pi-file pi-home-row pi-puzzle pi-rhythm pi-eraser
// section icons of the articles: pi-laptop pi-keyboard-show pi-filter
// pi-arrows-alt pi-backspace pi-bolt pi-brain pi-bullseye pi-calculator pi-calendar pi-camera pi-chart-bar
// pi-chart-histogram pi-chart-line pi-check-circle pi-check-square pi-clipboard pi-clock pi-code pi-cog pi-compare
// pi-compass pi-copy pi-daily-goal pi-desktop pi-directions pi-exclamation-circle pi-eye pi-eye-off pi-file
// pi-finger-tap pi-flag pi-focus pi-globe pi-hand pi-hashtag pi-home-row pi-hourglass pi-image pi-key pi-key-a
// pi-key-check pi-key-command pi-key-down pi-key-f pi-key-j pi-key-left pi-key-right pi-key-up pi-keyboard
// pi-keyboard-hide pi-keyboard-layout pi-keyboard-view-matrix pi-layers pi-leaf pi-library pi-lightbulb pi-list
// pi-list-check pi-map pi-map-pin pi-message pi-mobile pi-numpad pi-pause pi-pencil pi-percent pi-personal-best pi-pin
// pi-practice-loop pi-puzzle pi-question-circle pi-quote pi-refresh pi-replay pi-report pi-return pi-rhythm pi-search
// pi-shift pi-smile pi-sort-alt pi-spacebar pi-speedometer pi-stopwatch pi-target pi-terminal pi-text-cursor pi-th-large
// pi-trend-down pi-trend-up pi-typing pi-undo pi-volume-up

/** the articles of the list page grouped by topic, in the order of the topics; the ones without a topic come last */
export function blogGroups(text: BlogLanguage): { id: string; title: string; intro: string; icon?: string; block?: string; color?: string; articles: BlogArticle[] }[] {
  const topics = text.topics ?? [];
  const known = new Set(topics.map((topic) => topic.id));
  const groups = topics.map((topic) => ({ ...topic, articles: text.articles.filter((article) => article.topic === topic.id) }));
  const rest = text.articles.filter((article) => !article.topic || !known.has(article.topic));
  if (rest.length) groups.push({ id: "more", title: groups.length ? text.title : "", intro: "", articles: rest });
  return groups.filter((group) => group.articles.length > 0);
}

function Block({ block, lang }: { block: BlogBlock; lang: SiteLanguage }) {
  if ("h" in block) return <h2>{block.icon && <i aria-hidden="true" className={`pi ${block.icon}`} />}{block.h}</h2>;
  if ("h3" in block) return <h3>{block.h3}</h3>;
  if ("p" in block) return <p>{richText(block.p)}</p>;
  if ("list" in block) {
    const items = block.list.map((item, i) => <li key={i}>{richText(item)}</li>);
    return block.ordered ? <ol>{items}</ol> : <ul>{items}</ul>;
  }
  if ("drill" in block) return <Drill lang={lang} samples={block.drill} minutes={block.minutes} />;
  if ("free" in block) return <TypePad lang={lang} />;
  if ("plain" in block) return <pre className="blog-type-line"><code>{block.plain}</code></pre>;
  if ("visual" in block) return <BlogFigure visual={block.visual} captions={block.captions} lang={lang} />;
  if ("button" in block) return <p><a className="btn btn-primary" href={block.button.href}>{block.button.label}</a></p>;
  return (
    <div className="blog-table-wrap">
      <table className="blog-table">
        <thead><tr>{block.table.head.map((cell, i) => <th key={i} scope="col">{richText(cell)}</th>)}</tr></thead>
        <tbody>{block.table.rows.map((row, i) => <tr key={i}>{row.map((cell, j) => (j ? <td key={j}>{richText(cell)}</td> : <th key={j} scope="row">{richText(cell)}</th>))}</tr>)}</tbody>
      </table>
    </div>
  );
}

function ArticleRow({ article, text, lang }: { article: BlogArticle; text: BlogLanguage; lang: SiteLanguage }) {
  return (
    <article className="blog-row" id={rowId(article.slug)}>
      {article.image ? (
        <img className="blog-row-image" src={article.image.src} width={article.image.width} height={article.image.height} alt="" loading="lazy" decoding="async" />
      ) : (
        <span className="blog-row-icon" aria-hidden="true"><i className="pi pi-book-open" /></span>
      )}
      <div className="blog-row-text">
        <h3><a href={blogPath(lang, article.slug)}>{article.title}</a></h3>
        <p>{article.description}</p>
        <span className="blog-read" aria-hidden="true">{text.read} <i className="pi pi-arrow-right" /></span>
      </div>
    </article>
  );
}

function BlogList({ text, lang }: { text: BlogLanguage; lang: SiteLanguage }) {
  const groups = blogGroups(text);
  const titled = groups.filter((group) => group.title);
  const [topic, setTopic] = useState(groups[0]?.id);
  const tower = groups.flatMap(({ block, color, ...group }) => (block && color ? [{ ...group, block, color }] : []));
  const tone = (color?: string) => (color ? { "--topic": color } as CSSProperties : undefined);
  return (
    <>
      {tower.length > 0 && <BlogTower groups={tower} onTopic={setTopic} />}
      <header className="blog-heading"><h1>{text.title}</h1><p>{text.intro}</p></header>
      {titled.length > 1 && (
        <nav className="blog-topics" aria-label={blogUi(lang).topics}>
          {titled.map((group) => <a key={group.id} href={`#${group.id}`} className={group.id === topic ? "on" : undefined} style={tone(group.color)}>{group.block ? <img src={`/blocks/${group.block}.webp`} alt="" width={22} height={22} /> : group.icon && <i className={`pi ${group.icon}`} aria-hidden="true" />}{group.title} <span className="blog-count">{group.articles.length}</span></a>)}
        </nav>
      )}
      {groups.map((group) => (
        <section key={group.id} id={group.id} className="blog-topic" style={tone(group.color)} aria-labelledby={group.title ? `${group.id}-title` : undefined}>
          {group.title && <h2 id={`${group.id}-title`}>{group.block ? <img src={`/blocks/${group.block}.webp`} alt="" width={40} height={40} /> : group.icon && <i className={`pi ${group.icon}`} aria-hidden="true" />}{group.title}</h2>}
          {group.intro && <p className="blog-topic-intro">{group.intro}</p>}
          <div className="blog-list">{group.articles.map((article) => <ArticleRow key={article.slug} article={article} text={text} lang={lang} />)}</div>
        </section>
      ))}
    </>
  );
}

/**
 * A click on a link to another blog page opens it in place (the app is already loaded: only the article changes), as the app's own
 * menu does; a modified click, a link elsewhere and the prerendered page without the app work as ordinary links.
 */
function openInPlace(event: MouseEvent, navigate: (path: string) => void) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = (event.target as Element).closest?.("a[href]") as HTMLAnchorElement | null;
  const href = link?.getAttribute("href");
  if (!href?.startsWith("/") || link!.target) return;
  const [address, hash] = href.split("#");
  if (!parseBlogPath(address!)) return;
  event.preventDefault();
  navigate(href);
  if (hash) requestAnimationFrame(() => document.getElementById(hash)?.scrollIntoView());
}

/** `content`: every language (the prerender and tests); without it the page uses its own language's file, waiting for it if needed */
export function Blog({ lang, slug, content, onNavigate }: { lang: SiteLanguage; slug: string; content?: BlogContent | null; onNavigate?: (path: string) => void }) {
  const [characters, setCharacters] = useState("");
  const [seconds, setSeconds] = useState("60");
  const own = content === undefined ? loadedBlogLanguage(lang) : undefined;
  const text = content !== undefined ? content?.[lang] : own !== undefined ? own : use(loadBlogLanguage(lang));
  if (!text) return null;
  const article = text.articles.find((item) => item.slug === slug);
  const speed = grossWpm(characters, seconds);
  const topic = article?.topic ? text.topics?.find((item) => item.id === article.topic) : undefined;
  return <section className={`blog-page${article ? " blog-article" : ""}`} onClick={onNavigate ? (event) => openInPlace(event, onNavigate) : undefined}>
    {!article ? <BlogList text={text} lang={lang} /> : <article key={article.slug}>
      <p className="blog-crumbs"><a href={blogPath(lang)}><i className="pi pi-arrow-left" aria-hidden="true" /> {text.back}</a>{topic && <> · <a href={`${blogPath(lang)}#${topic.id}`}>{topic.title}</a></>}</p>
      <h1>{article.title}</h1><p className="blog-intro">{article.description}</p>
      {article.image && <img className="blog-hero" src={article.image.src} width={article.image.width} height={article.image.height} alt="" decoding="async" fetchPriority="high" />}
      {article.calculator && <div className="blog-calculator" aria-label={text.calculator}>
        <label><span><i className="pi pi-hashtag" aria-hidden="true" /> {text.characters}</span><input type="number" min="0" step="1" inputMode="numeric" value={characters} onChange={(e) => setCharacters(e.target.value)} /></label>
        <label><span><i className="pi pi-clock" aria-hidden="true" /> {text.seconds}</span><input type="number" min="0.01" step="any" inputMode="decimal" value={seconds} onChange={(e) => setSeconds(e.target.value)} /></label>
        <p aria-live="polite"><i className="pi pi-chart-line" aria-hidden="true" /> {speed === null ? text.empty : `${text.result}: ${new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(speed)} WPM`}</p>
      </div>}
      <div className="blog-guide">{article.blocks.map((block, index) => <Block key={index} block={block} lang={lang} />)}</div>
      <aside className="blog-practice">
        <h2><i className="pi pi-keyboard" aria-hidden="true" />{article.cta.title}</h2>
        {article.cta.text.map((line) => <p key={line}>{richText(line)}</p>)}
        <p><a className="btn btn-primary" href={article.cta.button.href}>{article.cta.button.label}</a></p>
      </aside>
      {article.related && article.related.length > 0 && <nav className="blog-related" aria-labelledby="blog-related-title">
        <h2 id="blog-related-title">{text.relatedTitle ?? text.back}</h2>
        <ul>{article.related.map((link) => <li key={link.href}><a href={link.href}>{link.label}</a></li>)}</ul>
      </nav>}
    </article>}
  </section>;
}

