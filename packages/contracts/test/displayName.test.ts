import { describe, expect, it } from "vitest";
import { checkDisplayName } from "../src/index.js";

const name = (s: string) => {
  const r = checkDisplayName(s);
  return r.ok ? r.name : null;
};

describe("display name rules", () => {
  it("accepts letters of any script, digits, spaces and basic punctuation, trimmed and NFC", () => {
    expect(name("  Ada  Lovelace ")).toBe("Ada Lovelace");
    expect(name("Typist-7K2Q")).toBe("Typist-7K2Q");
    expect(name("Zoë")).toBe("Zoë");
    // a decomposed e + combining diaeresis becomes one character
    expect(name("Zoë")).toBe("Zoë");
    expect(name("Юлия")).toBe("Юлия");
    expect(name("田中 太郎")).toBe("田中 太郎");
    expect(name("o'brien.j")).toBe("o'brien.j");
    expect(name("Player 1")).toBe("Player 1");
  });

  it("counts characters, not bytes: 2 to 24", () => {
    expect(name("A")).toBeNull();
    expect(name("Ab")).toBe("Ab");
    expect(name("田中")).toBe("田中");
    expect(name("a".repeat(24))).toBe("a".repeat(24));
    expect(name("a".repeat(25))).toBeNull();
    expect(name("   x   ")).toBeNull();
  });

  it("refuses control, zero-width and bidirectional characters", () => {
    for (const bad of ["Ad\u0000a", "Ad\na", "Ad\ta", "Ad​a", "Ad‍a", "Ad﻿a", "Ad‮a", "Ad⁦a", "Ad­a", "Ad a"]) expect(name(bad), JSON.stringify(bad)).toBeNull();
  });

  it("refuses markup and symbols, so a name is safe to show even without escaping", () => {
    for (const bad of ["<b>Ada</b>", "Ada<script>", "a&b", "a\"b", "a/b", "a\b", "a;b", "😀😀", "Ada 😀", "-Ada", "Ada-", "@ada"]) expect(name(bad), bad).toBeNull();
  });

  it("accepts vowel signs and accents of Hindi, Thai, Tamil and Burmese names", () => {
    // Priya Sharma, Somchai, Tamizh, Kyaw
    for (const ok of ["\u092a\u094d\u0930\u093f\u092f\u093e \u0936\u0930\u094d\u092e\u093e", "\u0e2a\u0e21\u0e0a\u0e32\u0e22 \u0e1c\u0e39\u0e49\u0e14\u0e35", "\u0ba4\u0bae\u0bbf\u0bb4\u0bcd", "\u1000\u103b\u1031\u102c\u103a"]) expect(name(ok), ok).toBe(ok);
  });

  it("refuses piles of marks, a mark without a letter, invisible marks, and a reserved name under marks", () => {
    const piles = ["Ad" + "\u0301".repeat(6) + "a", "A" + "\u0301".repeat(23), "Ad \u0301a", "A\u20dd b", "admin\ufe0f", "Ada\u3164", "a\u0332d\u0332m\u0332i\u0332n\u0332"];
    for (const bad of piles) expect(name(bad), JSON.stringify(bad)).toBeNull();
  });

  it("refuses reserved names in any case and spacing", () => {
    for (const bad of ["admin", "Admin", "MODERATOR", "TypeGuru", "Type Guru", "type-guru", "System", "support", "Ad.min"]) expect(name(bad), bad).toBeNull();
    // an accent, a dot or full-width letters do not make it another name
    for (const bad of ["\u00e1dmin", "a\u1e0dmin", "Typegur\u00fa", "\uff41\uff44\uff4d\uff49\uff4e"]) expect(name(bad), bad).toBeNull();
    expect(name("Administrator Ada")).toBe("Administrator Ada");
  });
});
