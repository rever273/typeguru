import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import en from "./locales/en";
import es from "./locales/es";
import ru from "./locales/ru";
import zh from "./locales/zh";
import hi from "./locales/hi";
import { chatSurvey } from "./locales/chatSurvey";
import { pathLanguage } from "../seo/site";

/**
 * The interface language. English is the default (the browser's language is not guessed); the choice is kept in this browser, and the
 * addresses such as /hi/ and /ru/ name their language (they are what a search engine shows). The text to
 * type is not translated. `locale` is used for dates and numbers, `flag` is a flag-icons country code.
 */
export const LANGUAGES = [
  { code: "en", name: "English", flag: "GB", locale: "en-AU" },
  { code: "hi", name: "हिन्दी", flag: "IN", locale: "hi-IN" },
  { code: "ru", name: "Русский", flag: "RU", locale: "ru-RU" },
  { code: "zh", name: "中文", flag: "CN", locale: "zh-CN" },
  { code: "es", name: "Español", flag: "ES", locale: "es-ES" },
] as const;
type Language = (typeof LANGUAGES)[number]["code"];

export const resources = {
  en: { translation: { ...en, chatSurvey: chatSurvey.en } },
  ru: { translation: { ...ru, chatSurvey: chatSurvey.ru } },
  zh: { translation: { ...zh, chatSurvey: chatSurvey.zh } },
  es: { translation: { ...es, chatSurvey: chatSurvey.es } },
  hi: { translation: { ...hi, chatSurvey: chatSurvey.hi } },
};

const STORAGE_KEY = "tg_lang";
const readLanguage = (): Language => {
  const named = typeof window === "undefined" ? null : pathLanguage(window.location.pathname) ?? (/^\/(ru|es|zh|hi)\/blog(?:\/|$)/.exec(window.location.pathname)?.[1] as Language | undefined) ?? (window.location.pathname.startsWith("/blog") ? "en" : null);
  if (named) return named;
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return LANGUAGES.find((l) => l.code === saved)?.code ?? "en";
  } catch {
    return "en";
  }
};

/** the page itself follows the language: `lang` (it also picks the right CJK glyphs), the tab title and the description */
const applyToDocument = (language: string) => {
  if (typeof document === "undefined") return;
  document.documentElement.lang = language === "zh" ? "zh-CN" : language;
  document.title = i18n.t("meta.title");
  document.querySelector('meta[name="description"]')?.setAttribute("content", i18n.t("meta.description"));
};
i18n.on("languageChanged", applyToDocument);

// the resources are bundled, so the first render already has its texts
void i18n.use(initReactI18next).init({ resources, lng: readLanguage(), fallbackLng: "en", initAsync: false, interpolation: { escapeValue: false } });
applyToDocument(i18n.language);

export function setLanguage(code: Language): void {
  try {
    localStorage.setItem(STORAGE_KEY, code);
  } catch {
    /* unavailable */
  }
  void i18n.changeLanguage(code);
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('tg:interface-language', { detail: code }));
}

export const currentLocale = (): string => LANGUAGES.find((l) => l.code === i18n.language)?.locale ?? "en-AU";

export default i18n;
