import { describe, expect, it } from "vitest";
import { TYPING_LANGUAGES, TYPING_PROFILES } from "@typeguru/contracts";
import { fingersFor, keyboardLayouts, keyboardViews, keyFor, readKeyboardLayout, saveKeyZones, thumbFor, typedWithAltGraph, typingKeyboardRows } from "../src/components/TypingKeyboard";

describe("thumb for the space bar", () => {
  it("is on the hand opposite to the previous character", () => {
    expect(thumbFor("e")).toBe("r");
    expect(thumbFor("n")).toBe("l");
    expect(thumbFor("N")).toBe("l"); // the Shift finger does not count
    expect(thumbFor(".")).toBe("l");
    expect(thumbFor("ф", "ru")).toBe("r");
    expect(thumbFor("о", "ru")).toBe("l");
    expect(thumbFor(null)).toBe("r");
  });
});

describe("letter layouts", () => {
  it("covers every letter of the alphabet on every layout, with the home keys drawn", () => {
    for (const lang of TYPING_LANGUAGES) {
      for (const id of keyboardLayouts(lang)) {
        for (const letter of TYPING_PROFILES[lang].alphabet) {
          expect(keyFor(letter, lang, id), `${lang}/${id}/${letter}`).not.toBeNull();
          expect(fingersFor(letter, lang, id).length, `${lang}/${id}/${letter}`).toBeGreaterThan(0);
        }
        for (const letter of Object.keys(TYPING_PROFILES[lang].aliases)) expect(keyFor(letter, lang, id), `${lang}/${id}/${letter}`).not.toBeNull();
        expect(keyboardViews(lang, id).length, `${lang}/${id}`).toBeGreaterThan(1);
        const rows = typingKeyboardRows(lang, id).join("");
        for (const letter of TYPING_PROFILES[lang].alphabet) expect(rows, `${lang}/${id}/${letter}`).toContain(letter);
      }
    }
  });

  it("puts the letters where the layout has them", () => {
    expect(keyFor("k", "en", "dvorak")).toEqual({ key: "k", shift: false });
    expect(typingKeyboardRows("en", "dvorak")).toEqual(["pyfgcrl", "aoeuidhtns", "qjkxbmwvz"]);
    expect(typingKeyboardRows("en", "colemak")[1]).toBe("arstdhneio");
    expect(typingKeyboardRows("en", "workman")[0]).toBe("qdrwbjfup");
  });

  it("draws every layout on a staggered board, the matrix and the split one", () => {
    expect(keyboardViews("en", "standard")).toEqual(["none", "ansi", "matrix", "split"]);
    expect(keyboardViews("en", "uk")).toEqual(["none", "iso", "matrix", "split"]);
    expect(keyboardViews("ru", "statica")).toEqual(["none", "ansi", "matrix", "split"]);
    expect(keyboardViews("es", "standard")).toEqual(["none", "iso", "matrix", "split"]);
    expect(keyboardViews("es", "latam")).toEqual(["none", "iso", "matrix", "split"]);
    // the ISO key left of Z is not on a flat board
    expect(fingersFor("<", "es", "latam", "iso")).toEqual(["lp"]);
    expect(fingersFor("<", "es", "latam", "matrix")).toEqual([]);
    expect(fingersFor("\u00f1", "es", "latam", "split")).toEqual(["rp"]);
    expect(keyFor("\u00a3", "en", "uk")).toEqual({ key: "3", shift: true });
    expect(keyFor("q", "en", "sturdy")).not.toBeNull();
  });

  it("types the Russian hard sign and shcha with AltGr on Statica", () => {
    expect(keyFor("ъ", "ru", "statica")).toEqual({ key: "ь", shift: false, altGraph: true });
    expect(keyFor("Щ", "ru", "statica")).toEqual({ key: "ш", shift: true, altGraph: true });
    expect(keyFor("ё", "ru", "statica")).toEqual({ key: "е", shift: false, altGraph: true });
    expect(fingersFor("ъ", "ru", "statica")).toContain("th");
    expect(typingKeyboardRows("ru", "statica")[0]).toContain("ьъ");
  });

  it("puts the hard sign under Shift on the phonetic and the Diktor layouts", () => {
    expect(keyFor("\u044a", "ru", "phonetic")).toEqual({ key: "5", shift: true });
    expect(keyFor("\u044d", "ru", "phonetic")).toEqual({ key: "\u044d", shift: false });
    expect(keyFor("\u044a", "ru", "diktor")).toEqual({ key: "\u044c", shift: true });
    expect(keyFor("\u042c", "ru", "diktor")).toEqual({ key: "2", shift: true });
    expect(keyFor("\u044a", "ru", "rulemak")).toEqual({ key: "\u044c", shift: false, altGraph: true });
    expect(typingKeyboardRows("ru", "phonetic").join("")).toContain("\u044a");
  });

  it("draws symmetric finger zones on a staggered board only", () => {
    expect(fingersFor("z", "en", "standard", "ansi")).toEqual(["lp"]);
    saveKeyZones("symmetric");
    try {
      expect(fingersFor("z", "en", "standard", "ansi")).toEqual(["lr"]);
      expect(fingersFor("b", "en", "standard", "ansi")).toEqual(["li"]);
      expect(fingersFor("8", "en", "standard", "ansi")).toEqual(["rm"]);
      expect(fingersFor("q", "en", "standard", "ansi")).toEqual(["lp"]);
      expect(fingersFor("z", "en", "standard", "matrix")).toEqual(["lp"]);
    } finally {
      saveKeyZones("standard");
    }
  });

  it("moves the bottom-left keys one finger over on a staggered Colemak-DH, not on a flat one", () => {
    expect(fingersFor("x", "en", "colemak-dh", "ansi")).toEqual(["lr"]);
    expect(fingersFor("z", "en", "colemak-dh", "ansi")).toEqual(["li"]);
    expect(fingersFor("z", "en", "colemak-dh", "matrix")).toEqual(["lp"]);
    expect(fingersFor("x", "en", "colemak-dh", "matrix")).toEqual(["lr"]);
  });

  it("starts Spanish on the Latin American layout and takes AltGr input of any Spanish layout", () => {
    expect(readKeyboardLayout("es")).toBe("latam");
    expect(readKeyboardLayout("en")).toBe("standard");
    expect(typedWithAltGraph("#", "es")).toBe(true); // AltGr+3 on the Spain layout, Shift+3 on the Latin American one
    expect(typedWithAltGraph("a", "es")).toBe(false);
  });

  it("keeps the default layout when the id is unknown, and the Spanish acute on the Latin American layout", () => {
    expect(keyFor("q", "en", "no-such-layout")).toEqual(keyFor("q", "en", "standard"));
    expect(keyFor("q", "en", "constructor")).toEqual(keyFor("q", "en", "standard"));
    expect(keyFor("|", "en", "dvorak")).toEqual({ key: "\\", shift: true });
    expect(keyFor("á", "es", "latam")).toEqual({ key: "a", shift: false, prefix: { key: "´", shift: false } });
    expect(keyFor("ñ", "es", "latam")).toEqual({ key: "ñ", shift: false });
  });
});
