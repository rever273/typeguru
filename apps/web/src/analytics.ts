/**
 * Visit statistics (Google Tag Manager with a GA4 tag, and Yandex Metrica), on unless the visitor turns them off, and only on the site's
 * own domain, so development, tests and other people's copies send nothing. Metrica keeps click maps but no Session Replay (off since 2026-12-21);
 * the `ym-hide-content` / `ym-disable-keys` marks stay so that switching it on by mistake still leaves personal parts out.
 */
const GTM_ID = "GTM-WCVWLVNF";
const METRIKA_ID = 114759146;
const ANALYTICS_HOST = "typeguru.org";
const STORAGE_KEY = "tg_analytics";
/** the event that opens the question again (the footer link) */
export const ASK_EVENT = "tg:analytics-ask";

export type Choice = "granted" | "denied";

type Ym = ((...args: unknown[]) => void) & { a?: unknown[]; l?: number };

declare global {
  interface Window {
    dataLayer?: unknown[];
    ym?: Ym;
  }
}

export const analyticsAvailable = (): boolean => typeof window !== "undefined" && window.location.hostname === ANALYTICS_HOST;

export function readChoice(): Choice | null {
  // a browser that says "do not sell or share" has already answered
  if ((navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl) return "denied";
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved === "granted" || saved === "denied" ? saved : null;
  } catch {
    return null;
  }
}

let loaded = false;
/** the address Metrica was last told about */
let lastPage = "";

/**
 * The counters' scripts are fetched once the page has loaded and the browser is idle, so they never hold up the first screen or the first
 * keystrokes. Their queues (dataLayer, ym) exist at once: what is recorded meanwhile is sent when they arrive.
 */
function addScript(src: string): void {
  const append = () => {
    const script = document.createElement("script");
    script.async = true;
    script.src = src;
    document.head.appendChild(script);
  };
  const idle = () => (typeof window.requestIdleCallback === "function" ? window.requestIdleCallback(append, { timeout: 4000 }) : window.setTimeout(append, 1000));
  if (document.readyState === "complete") idle();
  else window.addEventListener("load", idle, { once: true });
}

function loadMetrika(): void {
  // Yandex's own queue: calls made before the script arrives are kept as `arguments` objects
  const ym: Ym = (window.ym ??= function () {
    // eslint-disable-next-line prefer-rest-params
    (ym.a ??= []).push(arguments);
  } as Ym);
  ym.l = Date.now();
  addScript(`https://mc.yandex.ru/metrika/tag.js?id=${METRIKA_ID}`);
  lastPage = window.location.href;
  ym(METRIKA_ID, "init", { ssr: true, clickmap: true, referrer: document.referrer, url: lastPage, accurateTrackBounce: true, trackLinks: true });
}

/** moving between pages of the app does not load a document, so Metrica is told (GA4 notices by itself) */
export function trackPage(): void {
  if (!loaded || window.location.href === lastPage) return;
  window.ym?.(METRIKA_ID, "hit", window.location.href, { referer: lastPage });
  lastPage = window.location.href;
}

type PracticeFunnelEvent = 'practice_shown' | 'practice_typing_started' | 'practice_halfway' | 'practice_completed' | 'practice_second_started';
/** Anonymous milestones only: no text, key, lesson ID, or personal data. */
export function trackPracticeFunnel(event: PracticeFunnelEvent): void {
  if (!loaded || !analyticsAvailable() || readChoice() === 'denied') return;
  function gtag(..._args: unknown[]) { window.dataLayer?.push(arguments); }
  gtag('event', event, { send_to: 'G-KWJGEJGT2M' });
}

export function loadAnalytics(): void {
  if (loaded || !analyticsAvailable() || readChoice() === "denied") return;
  loaded = true;
  window.dataLayer ??= [];
  // gtag's own form: it reads the `arguments` object, not an array
  const gtag = function () {
    // eslint-disable-next-line prefer-rest-params
    window.dataLayer!.push(arguments);
  } as (...args: unknown[]) => void;
  // statistics only: nothing for advertising
  gtag("consent", "default", { analytics_storage: "granted", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" });
  window.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
  addScript(`https://www.googletagmanager.com/gtm.js?id=${GTM_ID}`);
  loadMetrika();
}

/** removes what Google Analytics and Metrica stored for this site */
function forgetCookies(): void {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith("_ym")) localStorage.removeItem(key);
  } catch {
    /* unavailable */
  }
  for (const name of document.cookie.split(";").map((c) => c.split("=")[0]!.trim())) {
    if (!/^(_g(a|id|at)|_ym)/.test(name)) continue;
    for (const domain of ["", `; domain=${ANALYTICS_HOST}`, `; domain=.${ANALYTICS_HOST}`]) document.cookie = `${name}=; Max-Age=0; path=/${domain}`;
  }
}

export function choose(choice: Choice): void {
  try {
    localStorage.setItem(STORAGE_KEY, choice);
  } catch {
    /* asked again next time */
  }
  if (choice === "granted") return loadAnalytics();
  forgetCookies();
  // a script already running cannot be unloaded: the page starts again without it
  if (loaded) window.location.reload();
}
