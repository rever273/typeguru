import { describe, expect, it } from "vitest";
import { Resvg } from "@resvg/resvg-js";
import { fontRules, hasOwnIcons, iconRules, iconSvg, readIcons, usedIcons } from "../icons";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

describe("TypeGuru icons", () => {
  it("keeps decorative emoji out of the UI, including guides and notifications", () => {
    const src = fileURLToPath(new URL("../src/", import.meta.url));
    for (const file of readdirSync(src, { recursive: true, encoding: "utf8" })) {
      if (!/\.(tsx?|css)$/.test(file)) continue;
      const text = readFileSync(path.join(src, file), "utf8");
      expect(text.match(/[\p{Emoji_Presentation}\uFE0F]/gu), file).toBeNull();
    }
  });

  it("stands in with the PrimeIcons font where the own drawings (private content) are missing", () => {
    expect(fontRules(["star", "trophy"])).toBe("");
    expect(fontRules(["star", "keyboard-view-iso"])).toMatch(/^\.pi-keyboard-view-iso::before\{content:"\\e[0-9a-f]+"\}$/);
  });

  it.skipIf(!hasOwnIcons)("renders each distinct drawing at menu size", () => {
    const drawings = new Set<string>();
    for (const [name, icon] of readIcons()) {
      const svg = iconSvg(icon.paths);
      expect(drawings.has(svg), name).toBe(false);
      drawings.add(svg);
      const image = new Resvg(svg, { fitTo: { mode: "width", value: 16 }, font: { loadSystemFonts: false } }).render();
      expect(image.pixels.some((value, i) => i % 4 === 3 && value > 0), name).toBe(true);
    }
  });

  it.skipIf(!hasOwnIcons)("emits only requested names and fails on typos", () => {
    const names = usedIcons();
    expect(names).toContain("keyboard");
    expect(names).not.toContain("google");
    const rules = iconRules(names);
    const selectors = [...rules.matchAll(/^\.pi-([\w-]+)\{/gm)].map(match => match[1]);
    expect(selectors).toEqual(names);
    expect(iconRules(["medal"])).toContain(".pi-medal{");
    expect(iconRules(["medal"])).not.toContain(".pi-medal-silver{");
    expect(() => iconRules(["unknown-icon"])).toThrow("Missing pi-unknown-icon");
  });
});
