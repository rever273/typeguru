/** The texts of the chat's questions, in every language: they come with the chat page, so no other page carries them. */
import i18n from "./index";
import { chatSurvey } from "./locales/chatSurvey";

for (const [code, texts] of Object.entries(chatSurvey)) i18n.addResourceBundle(code, "translation", { chatSurvey: texts }, true, true);
