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

  it("refuses reserved names in any case and spacing", () => {
    for (const bad of ["admin", "Admin", "MODERATOR", "TypeGuru", "Type Guru", "type-guru", "System", "support", "Ad.min"]) expect(name(bad), bad).toBeNull();
    expect(name("Administrator Ada")).toBe("Administrator Ada");
  });
});
