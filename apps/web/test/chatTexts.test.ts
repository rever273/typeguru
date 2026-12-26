import { expect, it } from "vitest";
import i18n, { loadLanguage } from "../src/i18n";
import { resources } from "../src/i18n/allResources";

it("adds the chat's texts to every language without keeping the rest of a language from being fetched", async () => {
  await import("../src/i18n/chatTexts");
  const ru = i18n.getFixedT("ru");
  expect(ru("chatSurvey.skip")).toBe(resources.ru.translation.chatSurvey.skip);
  await loadLanguage("ru");
  expect(ru("nav.top")).toBe(resources.ru.translation.nav.top);
  expect(ru("chatSurvey.skip")).toBe(resources.ru.translation.chatSurvey.skip);
});
