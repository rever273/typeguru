/**
 * Visit statistics (Google Tag Manager with a GA4 tag), loaded only after the visitor allows it and only on the site's own domain, so
 * development, tests and other people's copies send nothing. Nothing typed, no names and no addresses are given to it.
 */
export const GTM_ID = "GTM-WCVWLVNF";
export const ANALYTICS_HOST = "typeguru.org";
const STORAGE_KEY = "tg_analytics";
/** the event that opens the question again (the footer link) */
export const ASK_EVENT = "tg:analytics-ask";

export type Choice = "granted" | "denied";

declare global {
  interface Window {
    dataLayer?: unknown[];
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

export function loadAnalytics(): void {
  if (loaded || !analyticsAvailable() || readChoice() !== "granted") return;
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
  const script = document.createElement("script");
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtm.js?id=${GTM_ID}`;
  document.head.appendChild(script);
}

/** removes the cookies Google Analytics set on this site */
function forgetCookies(): void {
  for (const name of document.cookie.split(";").map((c) => c.split("=")[0]!.trim())) {
    if (!/^_g(a|id|at)/.test(name)) continue;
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
