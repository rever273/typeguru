import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_WORD_STYLE, italicOf, readWordStyle, saveWordStyle, wordStyleVars } from "../src/components/typingWordStyle";

const stored = (value: unknown) => {
  const map = new Map<string, string>(value === undefined ? [] : [["tg_typing_word_style", JSON.stringify(value)]]);
  vi.stubGlobal("localStorage", { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) });
};
afterEach(() => vi.unstubAllGlobals());

describe("the looks of real words and pseudo-words", () => {
  it("leaves Russian pseudo-words upright unless italic was chosen", () => {
    stored(undefined);
    expect(wordStyleVars(readWordStyle(), "ru")["--word-pseudo-style"]).toBe("normal");
    expect(wordStyleVars(readWordStyle(), "en")["--word-pseudo-style"]).toBe("italic");
    saveWordStyle({ ...DEFAULT_WORD_STYLE, pseudo: { ...DEFAULT_WORD_STYLE.pseudo, italic: true } });
    expect(italicOf(readWordStyle().pseudo, "ru")).toBe(true);
  });

  it("takes an italic saved by the old default as no choice, and keeps an upright one", () => {
    stored({ real: {}, pseudo: { italic: true }, cursor: "bar" });
    expect(readWordStyle().pseudo.italic).toBeNull();
    stored({ real: {}, pseudo: { italic: false } });
    expect(italicOf(readWordStyle().pseudo, "en")).toBe(false);
  });
});
