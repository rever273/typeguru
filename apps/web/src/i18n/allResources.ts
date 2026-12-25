/** Every interface language at once, for tests and build scripts. The app itself loads only the language in use (./index.ts). */
import en from "virtual:typeguru-locale/en";
import es from "virtual:typeguru-locale/es";
import ru from "virtual:typeguru-locale/ru";
import zh from "virtual:typeguru-locale/zh";
import hi from "virtual:typeguru-locale/hi";
import { chatSurvey } from "./locales/chatSurvey";

export const resources = {
  en: { translation: { ...en, chatSurvey: chatSurvey.en } },
  ru: { translation: { ...ru, chatSurvey: chatSurvey.ru } },
  zh: { translation: { ...zh, chatSurvey: chatSurvey.zh } },
  es: { translation: { ...es, chatSurvey: chatSurvey.es } },
  hi: { translation: { ...hi, chatSurvey: chatSurvey.hi } },
};
