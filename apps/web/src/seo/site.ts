/**
 * What search engines need and the app agrees with: the address of the home page in each interface language, and the HTML written into the
 * built pages (head tags, structured data, and the same text the About section shows). Pure functions: used by the app and by the build.
 */
const SITE_ORIGIN = "https://typeguru.org";

/** the home page of every interface language; English is the root and the default for everybody else */
export const HOME_PATHS = { en: "/", ru: "/ru/", es: "/es/", zh: "/zh/", hi: "/hi/" } as const;
export type SiteLanguage = keyof typeof HOME_PATHS;

/** where a visit on www or over plain HTTP belongs; null when the address is already right (or this is not the public site) */
export function canonicalAddress(at: { protocol: string; hostname: string; pathname: string; search: string; hash: string }): string | null {
  const host = new URL(SITE_ORIGIN).hostname;
  const wrong = at.hostname === `www.${host}` || (at.hostname === host && at.protocol === "http:");
  return wrong ? SITE_ORIGIN + at.pathname + at.search + at.hash : null;
}

const HTML_LANG: Record<SiteLanguage, string> = { en: "en", ru: "ru", es: "es", zh: "zh-CN", hi: "hi" };

/** the language an address names ("/ru", "/ru/"); null for every other address, where the saved choice applies */
export function pathLanguage(pathname: string): SiteLanguage | null {
  const match = /^\/(ru|es|zh|hi)\/?$/.exec(pathname);
  return match ? (match[1] as SiteLanguage) : null;
}

export const isHomePath = (pathname: string): boolean => pathname === "/" || pathLanguage(pathname) !== null;

interface AboutTexts {
  title: string;
  intro: string;
  howTitle: string;
  how1: string;
  how2: string;
  how3: string;
  featuresTitle: string;
  f1: string;
  f2: string;
  f3: string;
  f4: string;
  f5: string;
  f6: string;
  faqTitle: string;
  q1: string;
  a1: string;
  q2: string;
  a2: string;
  q3: string;
  a3: string;
  q4: string;
  a4: string;
  q5: string;
  a5: string;
  q6: string;
  a6: string;
}
export const HOW = ["how1", "how2", "how3"] as const;
export const FEATURES = ["f1", "f2", "f3", "f4", "f5", "f6"] as const;
export const FEATURE_ICONS: Record<(typeof FEATURES)[number], string> = { f1: "pi-globe", f2: "pi-chart-line", f3: "pi-sliders-h", f4: "pi-trophy", f5: "pi-heart", f6: "pi-box" };
export const FAQ = [["q1", "a1"], ["q2", "a2"], ["q3", "a3"], ["q4", "a4"], ["q5", "a5"], ["q6", "a6"]] as const;

interface PageTexts {
  meta: { title: string; description: string };
  about: AboutTexts;
  footer: { blog: string };
}

const escape = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const url = (path: string): string => SITE_ORIGIN + path;

const icon = (name: string): string => `<i class="pi ${name}" aria-hidden="true"></i>`;
const chevron = icon("pi-chevron-down about-chevron");

/** the markup of components/About.tsx (in the footer, as App.tsx places it), so nothing jumps when the app takes over */
function aboutHtml(a: AboutTexts): string {
  const e = escape;
  const how = `<section><h2>${icon("pi-compass")}${e(a.howTitle)}</h2><ol>${HOW.map((k) => `<li>${e(a[k])}</li>`).join("")}</ol></section>`;
  const features = `<section><h2>${icon("pi-star")}${e(a.featuresTitle)}</h2><ul class="about-features">${FEATURES.map((k) => `<li>${icon(FEATURE_ICONS[k])}<span>${e(a[k])}</span></li>`).join("")}</ul></section>`;
  const faq = FAQ.map(([q, x]) => `<details class="about-q"><summary><h3>${e(a[q])}</h3>${chevron}</summary><p>${e(a[x])}</p></details>`).join("");
  return `<details class="card about"><summary>${icon("pi-info-circle")}<h1>${e(a.title)}</h1>${chevron}</summary><p class="about-intro">${e(a.intro)}</p><div class="about-columns">${how}${features}</div><h2>${icon("pi-question-circle")}${e(a.faqTitle)}</h2>${faq}</details>`;
}

function structuredData(lang: SiteLanguage, texts: PageTexts): string {
  const data = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "WebSite", name: "TypeGuru", url: url("/") },
      { "@type": "WebApplication", name: "TypeGuru", url: url(HOME_PATHS[lang]), description: texts.meta.description, applicationCategory: "EducationalApplication", applicationSubCategory: "Typing tutor, typing game", operatingSystem: "Any", inLanguage: HTML_LANG[lang], isAccessibleForFree: true, featureList: FEATURES.map((k) => texts.about[k]), offers: { "@type": "Offer", price: "0", priceCurrency: "USD" } },
      // TypeWorld, the typing game of the site (D126), as its own page a search engine can show
      { "@type": "VideoGame", name: "TypeWorld", url: url("/world"), description: texts.about.a6, inLanguage: HTML_LANG[lang], isAccessibleForFree: true, genre: ["Educational game", "Typing game", "Sandbox"], gamePlatform: "Web browser", applicationCategory: "Game", operatingSystem: "Any", offers: { "@type": "Offer", price: "0", priceCurrency: "USD" } },
      { "@type": "FAQPage", inLanguage: HTML_LANG[lang], mainEntity: FAQ.map(([q, a]) => ({ "@type": "Question", name: texts.about[q], acceptedAnswer: { "@type": "Answer", text: texts.about[a] } })) },
    ],
  };
  // "<" is written as an escape, so a text can never close the script element
  return `<script type="application/ld+json">${JSON.stringify(data).replaceAll("<", "\\u003c")}</script>`;
}

/** replaces one thing of the template; a template that lost it must fail the build, not publish a page without it */
function put(html: string, pattern: RegExp, value: string): string {
  if (!pattern.test(html)) throw new Error(`index.html has no ${pattern}`);
  return html.replace(pattern, () => value);
}

function head(template: string, title: string, description: string, path: string): string {
  let html = put(template, /<title>[^<]*<\/title>/, `<title>${escape(title)}</title>`);
  for (const [attribute, value] of [['name="description"', description], ['property="og:description"', description], ['name="twitter:description"', description], ['property="og:title"', title], ['name="twitter:title"', title], ['property="og:url"', url(path)]] as const) {
    html = put(html, new RegExp(`<meta ${attribute} content="[^"]*" />`), `<meta ${attribute} content="${escape(value)}" />`);
  }
  return put(html, /<link rel="canonical" href="[^"]*" \/>/, `<link rel="canonical" href="${url(path)}" />`);
}

/** the home page of one language, from the built index.html */
/** `blog`: whether the build has a blog to link from the footer (its articles are private content) */
export function homePage(template: string, lang: SiteLanguage, texts: PageTexts, practiceMarkup = "", blog = false): string {
  const alternates = [...(Object.keys(HOME_PATHS) as SiteLanguage[]).map((l) => `<link rel="alternate" hreflang="${l === "zh" ? "zh" : l}" href="${url(HOME_PATHS[l])}" />`), `<link rel="alternate" hreflang="x-default" href="${url("/")}" />`].join("");
  let html = head(template, texts.meta.title, texts.meta.description, HOME_PATHS[lang]);
  html = put(html, /<html lang="[^"]*">/, `<html lang="${HTML_LANG[lang]}">`);
  html = put(html, /<\/head>/, `${alternates}${structuredData(lang, texts)}</head>`);
  const blogLink = `${lang === "en" ? "" : `/${lang}`}/blog/`;
  const headerSpace = practiceMarkup ? '<div class="topbar practice-static-header" aria-hidden="true"></div>' : "";
  return put(html, /<div id="root"><\/div>/, `<div id="root">${headerSpace}<main class="shell">${practiceMarkup}</main><footer class="site-footer">${aboutHtml(texts.about)}<div class="footer-links">${blog ? `<a href="${blogLink}">${escape(texts.footer.blog)}</a>` : ""}</div></footer></div>`);
}

/**
 * a personal page (PERSONAL_PAGES), which search engines must not keep: "noindex" in place of the canonical link to the home page, as the two
 * together contradict each other. robots.txt must leave these addresses open, or the crawler never sees the tag.
 */
export const PERSONAL_PAGES: readonly string[] = ["/stats", "/settings", "/login"];
export function personalPage(template: string): string {
  return put(template, /<link rel="canonical" href="[^"]*" \/>/, '<meta name="robots" content="noindex" />');
}

/** a page with its own title and address but no prerendered text (privacy, terms, licences) */
export function plainPage(template: string, path: string, title: string, description: string): string {
  return head(template, title, description, path);
}

export const PLAIN_PAGES = [
  { path: "/privacy", title: "Privacy Policy — TypeGuru", description: "What TypeGuru stores about learners and visitors, and your choices." },
  { path: "/terms", title: "Terms of use and chat rules — TypeGuru", description: "The terms of using the TypeGuru typing trainer and the rules of its chat." },
  { path: "/test", title: "Typing speed test — one minute, free | TypeGuru", description: "A free one-minute typing speed test with common words: see your WPM, accuracy and the speed of every key. No sign-up." },
  { path: "/world", title: "TypeWorld — a typing game: build a 3D world | TypeGuru", description: "Free typing game: every character you type earns points to build roads, castles, pyramids or a spaceship in one shared 3D world with other learners." },
  { path: "/licenses", title: "Licences and source code — TypeGuru", description: "TypeGuru is free software under AGPL-3.0: its source code, data and the licences of what it uses." },
] as const;
