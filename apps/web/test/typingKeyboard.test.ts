import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { lessonMarks } from "@typeguru/core";
import { TYPING_LANGUAGES, TYPING_PROFILES } from "@typeguru/contracts";
import { defaultAngleMod, digitKeyMarks, drawn, RENAMED_LAYOUTS, fingersFor, keyboardLayouts, keyboardViews, keyFor, readAngleMod, readKeyboardLayout, saveAngleMod, saveKeyZones, thumbFor, typedWithAltGraph, typedWithModifier, TypingKeyboard, typingKeyboardRows } from "../src/components/TypingKeyboard";
import { optionLetter, readKeyboardView, saveKeyboardView, toggleKeyboardView } from "../src/components/keyboardGeometry";

describe("the shortcut that hides and shows the drawn keyboard", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("brings back the hidden one, also in another language that shares the choice", () => {
    const map = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) });
    saveKeyboardView("matrix", "en");
    expect(toggleKeyboardView("en")).toBe("none");
    expect(readKeyboardView("ru")).toBe("none");
    expect(toggleKeyboardView("ru")).toBe("matrix");
    expect(readKeyboardView("en")).toBe("matrix");
    // Spanish has a choice of its own
    expect(toggleKeyboardView("es")).toBe("none");
    expect(readKeyboardView("en")).toBe("matrix");
  });
  it("brings back the one that was hidden in the settings", () => {
    const map = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) });
    saveKeyboardView("matrix", "en");
    saveKeyboardView("none", "en");
    expect(toggleKeyboardView("en")).toBe("matrix");
  });
  it("works both ways without storage: the page says what it shows", () => {
    const refuse = () => { throw new Error("blocked"); };
    vi.stubGlobal("localStorage", { getItem: refuse, setItem: refuse });
    const hidden = toggleKeyboardView("en", readKeyboardView("en"));
    expect(hidden).toBe("none");
    expect(toggleKeyboardView("en", hidden)).toBe("ansi");
  });
});

describe("thumb for the space bar", () => {
  it("is on the hand opposite to the previous character", () => {
    expect(thumbFor("e")).toBe("r");
    expect(thumbFor("n")).toBe("l");
    expect(thumbFor("N")).toBe("l"); // the Shift finger does not count
    expect(thumbFor(".")).toBe("l");
    expect(thumbFor("ф", "ru")).toBe("r");
    expect(thumbFor("о", "ru")).toBe("l");
    expect(thumbFor(null)).toBe("r");
    // after a letter with a dead key the letter's own key counts, not the accent's
    const accented = "\u00e1";
    const stroke = keyFor(accented, "es")!;
    expect(stroke.prefix).toBeDefined();
    expect(thumbFor(accented, "es")).toBe(thumbFor("a", "es"));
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

  it("draws every layout on a staggered board and the ergonomic sheet", () => {
    expect(keyboardViews("en", "standard")).toEqual(["none", "ansi", "iso", "matrix"]);
    expect(keyboardViews("en", "uk")).toEqual(["none", "iso", "matrix"]);
    expect(keyboardViews("ru", "statica")).toEqual(["none", "ansi", "iso", "matrix"]);
    expect(keyboardViews("en", "colemak-dh")).toEqual(["none", "ansi", "iso", "matrix"]);
    // on an ISO board the backslash is beside Enter and left of Z
    expect(fingersFor("\\", "en", "standard", "iso")).toEqual(["rp"]);
    expect(drawn("en", "standard", "iso").filter((k) => k.label === "\\")).toHaveLength(2);
    expect(keyboardViews("es", "standard")).toEqual(["none", "iso", "matrix"]);
    expect(keyboardViews("es", "latam")).toEqual(["none", "iso", "matrix"]);
    // the ISO key left of Z is not on the ergonomic sheet
    expect(fingersFor("<", "es", "latam", "iso")).toEqual(["lp"]);
    expect(fingersFor("<", "es", "latam", "matrix")).toEqual([]);
    expect(fingersFor("\u00f1", "es", "latam", "matrix")).toEqual(["rp"]);
    expect(keyFor("\u00a3", "en", "uk")).toEqual({ key: "3", shift: true });
    expect(keyFor("q", "en", "sturdy")).not.toBeNull();
  });

  it("draws only the letter block on the ergonomic sheet, with the keys beyond it that letters need", () => {
    const ids = (lang: "en" | "ru" | "es", layout: string) => drawn(lang, layout, "matrix").map((k) => k.id);
    const en = ids("en", "standard");
    expect(en).toHaveLength(32); // 3x10 and a space key per half
    for (const gone of ["1", "tab", "caps", "shift-l", "[", "'", "\\"]) expect(en).not.toContain(gone);
    expect(ids("ru", "standard")).toEqual(expect.arrayContaining(["\u0445", "\u044a", "\u0436", "\u044d"]));
    expect(ids("es", "latam")).toContain(keyFor("\u00e1", "es", "latam")!.prefix!.key);
    // digits and Shift are on the person's own layers: nothing to point at
    expect(fingersFor("1", "en", "standard", "matrix")).toEqual([]);
    expect(fingersFor("Q", "en", "standard", "matrix")).toEqual(["lp"]);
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

  // the letters of the bottom row, left to right, without the Shift keys
  const bottom = (lang: "en" | "ru" | "es", layout: string, geometry: "ansi" | "iso", angle: boolean) =>
    drawn(lang, layout, geometry, "standard", angle).filter((k) => k.y === drawn(lang, layout, geometry, "standard", angle).find((x) => x.id === "shift-l")!.y && !k.id.startsWith("shift")).map((k) => k.label).join("");

  it("swaps the bottom-left keys with the angle mod on any layout, on ANSI and on ISO", () => {
    expect(bottom("en", "standard", "ansi", false)).toBe("zxcvbnm,./");
    expect(bottom("en", "standard", "ansi", true)).toBe("xcvbznm,./");
    expect(bottom("en", "standard", "iso", true)).toBe("zxcvb\\nm,./");
    expect(bottom("en", "uk", "iso", true)).toBe("zxcvb\\nm,./");
    expect(bottom("ru", "standard", "ansi", true)).toBe("\u0447\u0441\u043c\u0438\u044f\u0442\u044c\u0431\u044e.");
    // Colemak-DH is published with the mod: off, it is the plain row; on ISO it matches the published ISO layout
    expect(bottom("en", "colemak-dh", "ansi", true)).toBe("xcdvzkh,./");
    expect(bottom("en", "colemak-dh", "ansi", false)).toBe("zxcdvkh,./");
    expect(bottom("en", "colemak-dh", "iso", true)).toBe("zxcdv\\kh,./");
    expect(bottom("en", "colemak-dh", "iso", false)).toBe("\\zxcdvkh,./");
    // Graphite Angle KP was Graphite with the mod: a saved choice of it becomes that
    expect(keyboardLayouts("en")).not.toContain("graphite-angle-kp");
    expect(RENAMED_LAYOUTS["graphite-angle-kp"]).toEqual({ id: "graphite", angle: true });
    // the fingers stay with their columns: Z by the pinky on the extra ISO key, the key it left by the ring finger
    expect(fingersFor("z", "en", "standard", "iso", "standard", true)).toEqual(["lp"]);
    expect(fingersFor("x", "en", "standard", "iso", "standard", true)).toEqual(["lr"]);
    expect(fingersFor("b", "en", "standard", "iso", "standard", true)).toEqual(["li"]);
    expect(fingersFor("z", "en", "standard", "ansi", "standard", true)).toEqual(["li"]);
    expect(fingersFor("z", "en", "standard", "matrix", "standard", true)).toEqual(["lp"]);
  });

  it("starts the angle mod as the layout's authors publish it and keeps the person's choice per layout", () => {
    expect(defaultAngleMod("en", "colemak-dh")).toBe(true);
    expect(defaultAngleMod("en", "canary")).toBe(true);
    expect(defaultAngleMod("en", "standard")).toBe(false);
    expect(defaultAngleMod("ru", "standard")).toBe(false);
    expect(readAngleMod("en", "colemak-dh")).toBe(true);
    saveAngleMod(false, "en", "colemak-dh");
    try {
      expect(readAngleMod("en", "colemak-dh")).toBe(false);
      expect(readAngleMod("en", "canary")).toBe(true);
      expect(fingersFor("z", "en", "colemak-dh", "ansi")).toEqual(["lp"]);
    } finally {
      saveAngleMod(true, "en", "colemak-dh");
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

describe("marks", () => {
  const labels = (props: Partial<Parameters<typeof TypingKeyboard>[0]>) =>
    [...renderToStaticMarkup(createElement(TypingKeyboard, { next: null, hands: false, highlight: true, layout: "standard", ...props })).matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]!.replaceAll("&amp;", "&").replaceAll("&quot;", '"').replaceAll("&#x27;", "'"));

  it("are on the standard and the default layout of every language", () => {
    for (const lang of TYPING_LANGUAGES) for (const layout of ["standard", readKeyboardLayout(lang)]) expect(lessonMarks(lang).filter((ch) => !keyFor(ch, lang, layout))).toEqual([]);
  });

  it("take the place of the digits only in a text that has marks of the digit keys and no digits", () => {
    expect(digitKeyMarks("tier! air", "en", "standard")?.get("2")).toBe("@");
    expect(digitKeyMarks("tier! 42", "en", "standard")).toBeNull();
    expect(digitKeyMarks("tier, air", "en", "standard")).toBeNull();
    expect(digitKeyMarks("слово; дом", "ru", "standard")?.get("3")).toBe("№");
    // letters above the digits (the phonetic layout) are not marks
    expect(digitKeyMarks("слово! дом", "ru", "phonetic")?.has("3")).toBe(false);
  });

  it("are written on the lit key, also when the other keys keep their digits", () => {
    expect(labels({ next: "!", text: "tier! air" }).slice(1, 4)).toEqual(["!", "@", "#"]);
    expect(labels({ next: "!", text: "tier! 42" }).slice(1, 4)).toEqual(["!", "2", "3"]);
    expect(labels({ next: "4", text: "tier! 42" }).slice(1, 5)).toEqual(["1", "2", "3", "4"]);
    expect(labels({ next: '"', text: '"air"' })).toContain('"');
    expect(labels({ next: "@", text: "@air", lang: "es" })).toContain("@"); // AltGr+2
  });

  it("are pressed with the Shift of the other hand", () => {
    expect(fingersFor("!", "en", "standard", "ansi", "standard", false)).toEqual(["lp", "rp"]);
    expect(fingersFor("(", "en", "standard", "ansi", "standard", false)).toEqual(["rr", "lp"]);
  });

  it("are taken with AltGr from any layout, with Option only when the lesson waits for them", () => {
    expect(typedWithModifier("@", "@", true, "en")).toBe(true);
    expect(typedWithModifier("ą", "a", true, "en")).toBe(false);
    expect(typedWithModifier("@", "@", false, "en")).toBe(true);
    expect(typedWithModifier("@", "a", false, "en")).toBe(false);
    expect(typedWithModifier("f", "f", false, "en")).toBe(false);
    // a dead key begins the mark; anywhere else it is a shortcut or a slip
    for (const altGraph of [true, false]) {
      expect(typedWithModifier("Dead", "~", altGraph, "en")).toBe(true);
      expect(typedWithModifier("Dead", "n", altGraph, "en")).toBe(false);
      expect(typedWithModifier("Dead", null, altGraph, "en")).toBe(false);
    }
  });
});

describe("a letter typed with Option on a Mac", () => {
  it("is a wrong key before its turn, and no shortcut of the menu; the rest stay shortcuts", () => {
    const cedilla = "\u00e7";
    expect(optionLetter(cedilla, true, false, "pt", true)).toBe(true);
    // in a pause, without Option, on another computer, a plain letter, a letter the language does not have
    expect(optionLetter(cedilla, true, true, "pt", true)).toBe(false);
    expect(optionLetter(cedilla, false, false, "pt", true)).toBe(false);
    expect(optionLetter(cedilla, true, false, "pt", false)).toBe(false);
    expect(optionLetter("t", true, false, "pt", true)).toBe(false);
    expect(optionLetter(cedilla, true, false, "de", true)).toBe(false);
    expect(optionLetter("\u2020", true, false, "pt", true)).toBe(false);
  });
});
