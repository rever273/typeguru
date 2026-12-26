import { describe, expect, it, vi } from "vitest";
import { capitalized, TYPING_LANGUAGES, TYPING_PROFILES } from "@typeguru/contracts";
import { lessonMarks } from "@typeguru/core";
import { drawn, fingersFor, isAccentOf, keyboardLayouts, keyFor, keyOn, layoutForBrowser, saveKeyboardLayout, sizeOf, takesDeadKey, thirdLevelKey, typedWithModifier } from "../src/components/keyboardGeometry";
import { judgePress } from "../src/components/judgePress";
import { capital, letterClass } from "../src/components/letterCase";

const NO_KEY = ["en/hands-down-neu +", "en/hands-down-neu =", "en/hands-down-neu \\", "en/hands-down-neu |", "ru/statica /", "ru/statica №", "ru/phonetic +", "ru/phonetic =", "ru/phonetic \\", "ru/phonetic №", "ru/phonetic %"];
const dead = (key: string, prefix: string, shift = false) => ({ key, shift: false, prefix: { key: prefix, shift } });

/** checked against the pictures of the system layouts (learn.microsoft.com/globalization/keyboards), not against the generated table */
describe("German, French and Portuguese boards", () => {
  it("AZERTY: accented letters on the digit row, digits and the full stop under Shift, the circumflex as a dead key", () => {
    expect(keyFor("é", "fr", "standard")).toEqual({ key: "é", shift: false });
    expect(keyFor("2", "fr", "standard")).toEqual({ key: "é", shift: true });
    expect(keyFor("0", "fr", "standard")).toEqual({ key: "à", shift: true });
    expect(keyFor(".", "fr", "standard")).toEqual({ key: ";", shift: true });
    expect(keyFor("'", "fr", "standard")).toEqual({ key: "'", shift: false });
    expect(keyFor("ù", "fr", "standard")).toEqual({ key: "ù", shift: false });
    expect(keyFor("ê", "fr", "standard")).toEqual(dead("e", "^"));
    expect(keyFor("ï", "fr", "standard")).toEqual(dead("i", "^", true));
    expect(keyFor("~", "fr", "standard")).toEqual({ key: " ", shift: false, prefix: { key: "é", shift: false, altGraph: true } });
    // the character itself is not on the dead key
    expect(keyFor("^", "fr", "standard")).toEqual({ key: "ç", shift: false, altGraph: true });
    expect(keyFor("@", "fr", "standard")).toEqual({ key: "à", shift: false, altGraph: true });
    expect(fingersFor("è", "fr", "standard", "iso", "standard", false)).toEqual(["ri"]);
    expect(fingersFor("m", "fr", "standard", "iso", "standard", false)).toEqual(["rp"]);
  });

  it("the other French boards: é alone has a key in Canada, all four in Belgium and Switzerland but for ç, all on BÉPO", () => {
    expect(keyFor("é", "fr", "fr-ca")).toEqual({ key: "é", shift: false });
    expect(keyFor("è", "fr", "fr-ca")).toEqual(dead("e", "`"));
    expect(keyFor("à", "fr", "fr-ca")).toEqual(dead("a", "`"));
    expect(keyFor("ç", "fr", "fr-ca")).toEqual(dead("c", "¸"));
    for (const letter of "éèàçù") expect(keyFor(letter, "fr", "fr-be"), letter).toEqual({ key: letter, shift: false });
    expect(keyFor("!", "fr", "fr-be")).toEqual({ key: "!", shift: false });
    expect(keyFor("ç", "fr", "fr-ch")).toEqual({ key: "4", shift: true });
    expect(keyFor("ù", "fr", "fr-ch")).toEqual(dead("u", "^", true));
    for (const letter of "éèàçê") expect(keyFor(letter, "fr", "bepo"), letter).toEqual({ key: letter, shift: false });
    expect(keyFor("ù", "fr", "bepo")).toEqual({ key: "u", shift: false, altGraph: true });
    expect(keyFor("ï", "fr", "bepo")).toEqual({ key: "i", shift: false, prefix: { key: "i", shift: false, altGraph: true } });
  });

  it("QWERTZ, and s in place of ß on the Swiss board", () => {
    for (const letter of "äöüß") expect(keyFor(letter, "de", "standard"), letter).toEqual({ key: letter, shift: false });
    expect(keyFor("Ä", "de", "standard")).toEqual({ key: "ä", shift: true });
    expect(keyFor("?", "de", "standard")).toEqual({ key: "ß", shift: true });
    expect(keyFor("@", "de", "standard")).toEqual({ key: "q", shift: false, altGraph: true });
    expect(keyFor("ä", "de", "de-us")).toEqual({ key: "a", shift: false, altGraph: true });
    expect(keyFor("ß", "de", "de-ch")).toEqual({ key: "s", shift: false });
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => undefined });
    expect(judgePress("s", "ß", false, "de")).toBe("wrong");
    saveKeyboardLayout("de-ch", "de");
    expect(judgePress("s", "ß", false, "de")).toBe("right");
    expect(judgePress("ß", "ß", false, "de")).toBe("right");
    expect(judgePress("a", "ß", false, "de")).toBe("wrong");
    expect(judgePress("ß", "s", false, "de")).toBe("wrong");
    saveKeyboardLayout("standard", "de");
    vi.unstubAllGlobals();
  });

  it("Neo reaches its symbols with a key of the other hand, not with AltGr", () => {
    expect(keyFor("?", "de", "neo")).toEqual({ key: "s", shift: false, altGraph: true });
    expect(thirdLevelKey("de", "neo", "ri")).toBe("caps");
    expect(thirdLevelKey("de", "neo", "li")).toBe("③");
    expect(thirdLevelKey("de", "standard", "li")).toBe("alt-r");
    expect(keyFor("{", "de", "bone")).toEqual({ key: "i", shift: false, altGraph: true });
  });

  it("ABNT2: tilde and acute as dead keys, ç with a key, one more key before a shorter right Shift", () => {
    expect(keyFor("ç", "pt", "standard")).toEqual({ key: "ç", shift: false });
    expect(keyFor("ã", "pt", "standard")).toEqual(dead("a", "~"));
    expect(keyFor("ê", "pt", "standard")).toEqual(dead("e", "~", true));
    expect(keyFor("à", "pt", "standard")).toEqual(dead("a", "´", true));
    expect(keyFor("?", "pt", "standard")).toEqual({ key: "/", shift: true });
    const keys = drawn("pt", "standard", "iso", "standard", false);
    expect(keyOn(keys, "/")!.x).toBeGreaterThan(keyOn(keys, ";")!.x);
    expect(keyOn(keys, "/")!.x + keyOn(keys, "/")!.w).toBeLessThan(keyOn(keys, "shift-r")!.x);
    expect(sizeOf(keys)).toEqual(sizeOf(drawn("en", "standard", "iso", "standard", false)));
    expect(keyFor("ç", "pt", "us-intl")).toEqual(dead("c", "'"));
    expect(keyFor("ã", "pt", "us-intl")).toEqual(dead("a", "`", true));
  });

  it("lights only keys that are drawn, for every letter on every shape with a digit row", () => {
    for (const lang of ["de", "fr", "pt", "es"] as const) for (const id of keyboardLayouts(lang)) {
      const keys = drawn(lang, id, "iso", "standard", false);
      for (const letter of [...TYPING_PROFILES[lang].alphabet, ...Object.keys(TYPING_PROFILES[lang].aliases)]) {
        const hit = keyFor(letter, lang, id)!;
        for (const stroke of hit.prefix ? [hit.prefix, hit] : [hit]) expect(keyOn(keys, stroke.key), `${lang}/${id}/${letter}`).toBeDefined();
      }
    }
  });

  it("makes a capital with the dead key where Shift gives another letter", () => {
    expect(keyFor("Ä", "de", "de-ch")).toEqual({ key: "a", shift: true, prefix: { key: "¨", shift: false } });
    expect(keyFor("Ü", "de", "de-ch")).toEqual({ key: "u", shift: true, prefix: { key: "¨", shift: false } });
    expect(keyFor("Ç", "pt", "standard")).toEqual({ key: "ç", shift: true });
  });

  it("shows a mark of a dead key with the space after it, and the Windows places of the others", () => {
    const space = (key: string, shift = false, more = {}) => ({ key: " ", shift: false, prefix: { key, shift, ...more } });
    expect(keyFor("^", "fr", "fr-ca")).toEqual(space("^"));
    expect(keyFor("~", "de", "de-ch")).toEqual(space("^", false, { altGraph: true }));
    expect(keyFor("'", "pt", "us-intl")).toEqual(space("'"));
    expect(keyFor('"', "pt", "us-intl")).toEqual(space("'", true));
    expect(keyFor("\\", "fr", "fr-be")).toEqual({ key: "<", shift: false, altGraph: true });
    expect(keyFor("|", "fr", "fr-ch")).toEqual({ key: "7", shift: false, altGraph: true });
    expect(keyFor("_", "fr", "bepo")).toEqual({ key: " ", shift: false, altGraph: true });
  });

  it("has a stroke on every layout for everything a lesson asks for", () => {
    const missing: string[] = [];
    for (const lang of TYPING_LANGUAGES) for (const id of keyboardLayouts(lang)) {
      const { alphabet, aliases } = TYPING_PROFILES[lang];
      const letters = [...alphabet, ...Object.keys(aliases)];
      for (const ch of [...letters, ...letters.map((l) => capitalized(lang, l)), ..."0123456789", ...lessonMarks(lang)]) if (!keyFor(ch, lang, id)) missing.push(`${lang}/${id} ${ch}`);
    }
    // marks that these layouts do not have at all; any other mark passes for them (useLessonKeys)
    expect(missing).toEqual(NO_KEY);
  });

  it("takes the letter the lesson waits for with AltGr or Option, whatever keyboard is drawn", () => {
    for (const [lang, letter] of [["fr", "ù"], ["de", "ä"], ["de", "ß"], ["pt", "ç"], ["es", "á"]] as const) for (const altGraph of [true, false]) {
      expect(typedWithModifier(letter, letter, altGraph, lang), letter).toBe(true);
      expect(typedWithModifier("Dead", letter, altGraph, lang), letter).toBe(letter !== "ß");
    }
    // Alt with a letter that is not asked for stays a shortcut of the browser
    expect([typedWithModifier("d", "ä", false, "de"), typedWithModifier("d", "d", false, "de")]).toEqual([false, false]);
    expect(typedWithModifier("Dead", "n", true, "de")).toBe(false);
  });

  it("opens the field for a dead key: always in a language with accents, in German for ä ö ü and marks", () => {
    expect([takesDeadKey("ä", "de"), takesDeadKey("Ö", "de"), takesDeadKey("^", "de"), takesDeadKey("n", "de"), takesDeadKey("ß", "de"), takesDeadKey(null, "de")]).toEqual([true, true, true, false, false, false]);
    expect([takesDeadKey("n", "fr"), takesDeadKey("n", "en")]).toEqual([true, false]);
    expect([isAccentOf("´", "á"), isAccentOf("~", "ã"), isAccentOf("´", "a"), isAccentOf("a", "ã"), isAccentOf("´", null)]).toEqual([true, true, false, false, false]);
  });

  it("starts with the board of the country the browser names", () => {
    expect(layoutForBrowser("fr", ["fr-CA", "en-CA"])).toBe("fr-ca");
    expect(layoutForBrowser("fr", ["en-US", "fr-BE"])).toBe("fr-be");
    expect(layoutForBrowser("fr", ["fr-FR"])).toBe("standard");
    expect(layoutForBrowser("fr", ["fr", "en-CA"])).toBe("standard");
    expect(layoutForBrowser("de", ["de-CH"])).toBe("de-ch");
    expect(layoutForBrowser("de", ["de-AT"])).toBe("standard");
    expect(layoutForBrowser("pt", ["pt-BR"])).toBe("standard");
    expect(layoutForBrowser("pt", ["pt-PT"])).toBe("pt-pt");
    expect(layoutForBrowser("es", ["es-MX"])).toBe("latam");
    expect(layoutForBrowser("en", ["en-GB"])).toBe("standard");
    // Apple's own keyboards
    expect(layoutForBrowser("fr", ["fr-FR"], true)).toBe("fr-mac");
    expect(layoutForBrowser("fr", ["fr-CA"], true)).toBe("fr-csa");
    expect(layoutForBrowser("fr", ["fr-BE"], true)).toBe("fr-be");
    expect(layoutForBrowser("pt", ["pt-BR"], true)).toBe("us-intl");
    expect(layoutForBrowser("pt", ["pt-PT"], true)).toBe("pt-pt");
    expect(layoutForBrowser("de", ["de-DE"], true)).toBe("standard");
    expect(layoutForBrowser("es", ["es-MX"], true)).toBe("latam");
  });

  it("draws Apple's French boards, and takes curly quotes for the plain ones", () => {
    for (const letter of "éèàçù") expect(keyFor(letter, "fr", "fr-csa"), letter).toEqual({ key: letter, shift: false });
    expect(keyFor("'", "fr", "fr-csa")).toEqual({ key: ",", shift: true });
    expect(keyFor("!", "fr", "fr-mac")).toEqual({ key: "!", shift: false });
    expect(keyFor("_", "fr", "fr-mac")).toEqual({ key: "-", shift: true });
    expect([judgePress("’", "'", false, "fr"), judgePress("”", '"', true, "fr"), judgePress("’", '"', false, "fr")]).toEqual(["right", "right", "wrong"]);
  });

  it("shows ß as it is on the key", () => {
    expect(["ß", "ä", "ç"].map(capital)).toEqual(["ß", "Ä", "Ç"]);
    expect([letterClass("ß"), letterClass("s"), letterClass(null)]).toEqual([" as-is", "", ""]);
  });
});
