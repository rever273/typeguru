/** Every interface language at once, for tests and build scripts. The app itself loads only the language in use (./index.ts). */
import en from "virtual:typeguru-locale/en";
import es from "virtual:typeguru-locale/es";
import ru from "virtual:typeguru-locale/ru";
import zh from "virtual:typeguru-locale/zh";
import hi from "virtual:typeguru-locale/hi";
import de from "virtual:typeguru-locale/de";
import fr from "virtual:typeguru-locale/fr";
import pt from "virtual:typeguru-locale/pt";
import enWorld from "./locales/world/en";
import ruWorld from "./locales/world/ru";
import zhWorld from "./locales/world/zh";
import esWorld from "./locales/world/es";
import hiWorld from "./locales/world/hi";
import deWorld from "./locales/world/de";
import frWorld from "./locales/world/fr";
import ptWorld from "./locales/world/pt";
import { chatSurvey } from "./locales/chatSurvey";

export const resources = {
  en: { translation: { ...en, ...enWorld, chatSurvey: chatSurvey.en } },
  ru: { translation: { ...ru, ...ruWorld, chatSurvey: chatSurvey.ru } },
  zh: { translation: { ...zh, ...zhWorld, chatSurvey: chatSurvey.zh } },
  es: { translation: { ...es, ...esWorld, chatSurvey: chatSurvey.es } },
  hi: { translation: { ...hi, ...hiWorld, chatSurvey: chatSurvey.hi } },
  de: { translation: { ...de, ...deWorld, chatSurvey: chatSurvey.de } },
  fr: { translation: { ...fr, ...frWorld, chatSurvey: chatSurvey.fr } },
  pt: { translation: { ...pt, ...ptWorld, chatSurvey: chatSurvey.pt } },
};
