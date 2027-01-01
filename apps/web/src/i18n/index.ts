import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import en from "virtual:typeguru-locale/en";
import { HTML_LANG, LANGUAGE_PREFIXES, pathLanguage } from "../seo/site";

/**
 * The interface language. English is the default (the browser's language is not guessed); the choice is kept in this browser, and the
 * addresses such as /hi/ and /ru/ name their language (they are what a search engine shows; it is kept when nothing was chosen). The text to
 * type is not translated. `locale` is used for dates and numbers, `flag` is a flag-icons country code.
 */
export const LANGUAGES = [
  { code: "en", name: "English", flag: "GB", locale: "en-AU" },
  { code: "hi", name: "हिन्दी", flag: "IN", locale: "hi-IN" },
  { code: "ru", name: "Русский", flag: "RU", locale: "ru-RU" },
  { code: "zh", name: "中文", flag: "CN", locale: "zh-CN" },
  { code: "es", name: "Español", flag: "ES", locale: "es-ES" },
  { code: "de", name: "Deutsch", flag: "DE", locale: "de-DE" },
  { code: "fr", name: "Français", flag: "FR", locale: "fr-FR" },
  { code: "pt", name: "Português", flag: "BR", locale: "pt-BR" },
] as const;
type Language = (typeof LANGUAGES)[number]["code"];

// English is bundled (it is also the fallback); every other language is its own file, fetched only when it is used
const LOADERS: Record<Exclude<Language, "en">, () => Promise<{ default: object }>> = {
  ru: () => import("virtual:typeguru-locale/ru"),
  zh: () => import("virtual:typeguru-locale/zh"),
  es: () => import("virtual:typeguru-locale/es"),
  de: () => import("virtual:typeguru-locale/de"),
  fr: () => import("virtual:typeguru-locale/fr"),
  pt: () => import("virtual:typeguru-locale/pt"),
  hi: () => import("virtual:typeguru-locale/hi"),
};

/** the texts of TypeWorld, which only its page needs (sharedWorldTexts.ts says which of them every page has) */
const WORLD_LOADERS: Record<Language, () => Promise<{ default: object }>> = {
  en: () => import("./locales/world/en"),
  ru: () => import("./locales/world/ru"),
  zh: () => import("./locales/world/zh"),
  es: () => import("./locales/world/es"),
  hi: () => import("./locales/world/hi"),
  de: () => import("./locales/world/de"),
  fr: () => import("./locales/world/fr"),
  pt: () => import("./locales/world/pt"),
};

const STORAGE_KEY = "tg_lang";
const BLOG = new RegExp(`^/(${LANGUAGE_PREFIXES})/blog(?:/|$)`);
const readLanguage = (): Language => {
  const path = typeof window === "undefined" ? "" : window.location.pathname;
  const named = pathLanguage(path) ?? (BLOG.exec(path)?.[1] as Language | undefined) ?? null;
  try {
    const saved = LANGUAGES.find((l) => l.code === localStorage.getItem(STORAGE_KEY))?.code;
    // kept for the pages without a language in their address; a choice made earlier stays (D281)
    if (named && !saved) localStorage.setItem(STORAGE_KEY, named);
    return named ?? (path.startsWith("/blog") ? "en" : (saved ?? "en"));
  } catch {
    return named ?? "en";
  }
};

/** the page itself follows the language: `lang` (it also picks the right CJK glyphs), the tab title and the description */
const applyToDocument = (language: string) => {
  if (typeof document === "undefined") return;
  document.documentElement.lang = HTML_LANG[language as Language] ?? language;
  document.title = i18n.t("meta.title");
  document.querySelector('meta[name="description"]')?.setAttribute("content", i18n.t("meta.description"));
};
i18n.on("languageChanged", applyToDocument);

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en } },
  lng: readLanguage(),
  fallbackLng: "en",
  initAsync: false,
  interpolation: { escapeValue: false },
});

/** the languages whose texts are here (the chat adds its own texts to every language, so a bundle alone does not say so) */
const loaded = new Set<string>(["en"]);

/** the languages whose world texts are here; the world page has been asked for, so a language chosen later brings them too */
const worldLoaded = new Set<string>();
let worldWanted = false;

async function addWorldTexts(code: string): Promise<void> {
  if (worldLoaded.has(code) || !(code in WORLD_LOADERS)) return;
  const { default: texts } = await WORLD_LOADERS[code as Language]();
  i18n.addResourceBundle(code, "translation", texts, true, true);
  worldLoaded.add(code);
}

/** fetched with the world page, before it is shown */
export function loadWorldTexts(): Promise<void> {
  worldWanted = true;
  return addWorldTexts(i18n.language);
}

/** fetches a language's texts once; the common ones of English are always there */
export async function loadLanguage(code: string): Promise<void> {
  if (!loaded.has(code) && code in LOADERS) {
    const { default: texts } = await LOADERS[code as keyof typeof LOADERS]();
    i18n.addResourceBundle(code, "translation", texts, true, true);
    loaded.add(code);
  }
  if (worldWanted) await addWorldTexts(code);
}

/** resolves when the starting language has its texts: main.tsx renders only then, so the page never flashes English first */
export const languageReady: Promise<void> = loadLanguage(i18n.language)
  .catch(() => loadLanguage("en").catch(() => undefined).then(() => i18n.changeLanguage("en")).then(() => undefined))
  .then(() => applyToDocument(i18n.language));

/** the latest choice: a language whose file arrives after a newer choice is not switched to */
let chosen = 0;

export function setLanguage(code: Language): void {
  const mine = ++chosen;
  try {
    localStorage.setItem(STORAGE_KEY, code);
  } catch {
    /* unavailable */
  }
  // the change is announced once the language is in use (the lesson follows it with its keyboard); a file that cannot be fetched leaves
  // the interface as it is, and the language is tried again at the next visit
  void loadLanguage(code)
    .then(() => (mine === chosen ? i18n.changeLanguage(code) : undefined))
    .then(() => {
      if (mine === chosen && typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('tg:interface-language', { detail: code }));
    })
    .catch(() => undefined);
}

export const currentLocale = (): string => LANGUAGES.find((l) => l.code === i18n.language)?.locale ?? "en-AU";

export default i18n;
