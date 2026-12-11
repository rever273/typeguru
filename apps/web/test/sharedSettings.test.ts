import { describe, expect, it } from "vitest";
import { parseSharedSettings, sharedSettingsPatch, sharedSettingsPath } from "../src/components/sharedSettings";

describe("settings in a link", () => {
  it("reads and rounds the text settings", () => {
    expect(parseSharedSettings("?words=300&caps=22&punct=30&nums=15")).toEqual({ words: 300, capitals: 20, punctuation: 30, numbers: 15 });
  });
  it("clamps values and drops anything that is not a short number or a known layout", () => {
    expect(parseSharedSettings("?words=999&caps=-5&punct=abc&nums=1e2&lang=xx&x=<script>")).toEqual({ words: 300 });
    expect(parseSharedSettings("?lang=ru&acc=10&goal=500")).toEqual({ lang: "ru", accuracy: 80, goal: 150 });
    expect(parseSharedSettings("")).toBeNull();
    expect(parseSharedSettings("?foo=1")).toBeNull();
  });
  it("makes a link that reads back the same", () => {
    const text = { words: 100, capitals: 25, punctuation: 0, numbers: 5 };
    const path = sharedSettingsPath("/test", text);
    expect(path.startsWith("/test?")).toBe(true);
    expect(parseSharedSettings(path.slice(5))).toEqual({ words: 100, capitals: 25, punctuation: 0, numbers: 5 });
  });
  it("puts speed targets under the layout of the link, or the current one", () => {
    expect(sharedSettingsPatch({ goal: 60 }, "en")).toEqual({ trainingTargets: { en: { typingKeysGoalWpm: 60 } } });
    expect(sharedSettingsPatch({ lang: "ru", words: 10 }, "en")).toEqual({ typingLanguage: "ru", typingLanguageAuto: false, typingKeysWords: 10 });
  });
});
