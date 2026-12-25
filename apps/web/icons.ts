import { existsSync, readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

const src = fileURLToPath(new URL("./src/", import.meta.url));
// the drawings are private content (private/site/icons.json); without them the free PrimeIcons font stands in
const catalog = fileURLToPath(new URL("../../private/site/icons.json", import.meta.url));
export const hasOwnIcons = existsSync(catalog);
const stylesheet = path.join(src, "icons/typeguru.css");
const brands = new Set(["github", "google", "telegram", "discord", "facebook", "twitter"]);
type Glyph = [outline: string, detail?: string, solid?: boolean];

export function readIcons() {
  const groups: Record<string, Record<string, Glyph>> = JSON.parse(readFileSync(catalog, "utf8"));
  const icons = new Map<string, { category: string; paths: Glyph }>();
  for (const [category, entries] of Object.entries(groups)) {
    for (const [name, paths] of Object.entries(entries)) {
      if (icons.has(name) || brands.has(name) || !/^[a-z0-9-]+$/.test(name)) throw Error("Invalid icon name: " + name);
      icons.set(name, { category, paths });
    }
  }
  return icons;
}

// Scan complete class names, including maps used by React and prerendered pages.
export function usedIcons() {
  const used = new Set<string>();
  for (const file of readdirSync(src, { recursive: true, encoding: "utf8" })) {
    if (!/\.tsx?$/.test(file) || /\.(test|spec)\.tsx?$/.test(file)) continue;
    const source = readFileSync(path.join(src, file), "utf8");
    for (const [, name] of source.matchAll(/\bpi-([a-z0-9-]+)/g)) {
      if (name && !brands.has(name)) used.add(name);
    }
  }
  return [...used].sort();
}

export function iconSvg([outline, detail, solid]: Glyph, main = "#dce6fb", accent = "#ac96ff") {
  const line = (d: string, color: string, width: number, filled = false) =>
    `<path d='${d}' fill='${filled ? color : "none"}' stroke='${color}' stroke-width='${width}' stroke-linecap='round' stroke-linejoin='round'/>`;
  return `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'>${outline ? line(outline, main, 1.95, solid) : ""}${detail ? line(detail, accent, 2) : ""}</svg>`;
}

export function iconRules(names: string[]) {
  const icons = readIcons();
  const mask = (paths: Glyph) => {
    const data = iconSvg(paths, "black", "black").replaceAll("<", "%3C").replaceAll(">", "%3E");
    return `url("data:image/svg+xml,${data}")`;
  };
  return names.map(name => {
    const icon = icons.get(name);
    if (!icon) throw Error(`Missing pi-${name} in private/site/icons.json`);
    const [outline, detail, solid] = icon.paths;
    const second = detail ? `--detail:${mask(["", detail])};` : "";
    return `.pi-${name}{--glyph:${mask([outline, "", solid])};${second}}`;
  }).join("\n");
}

/** without the own drawings: the font's glyph where it has the name, its plain circle for every other */
export function fontRules(names: string[]) {
  const font = readFileSync(createRequire(import.meta.url).resolve("primeicons/primeicons.css"), "utf8");
  const known = new Set([...font.matchAll(/\.pi-([a-z0-9-]+):before/g)].map((match) => match[1]!));
  const circle = /\.pi-circle-fill:before\s*\{\s*content:\s*("[^"]+")/.exec(font)![1]!;
  return names.filter((name) => !known.has(name)).map((name) => `.pi-${name}::before{content:${circle}}`).join("\n");
}

export function typeGuruIcons(): Plugin {
  let selected = "";
  return {
    name: "typeguru-icons",
    enforce: "pre",
    transform(code, id) {
      if (path.normalize(id.split("?")[0]!) !== stylesheet) return;
      const names = usedIcons();
      selected = names.join();
      if (!hasOwnIcons) return fontRules(names);
      this.addWatchFile(catalog);
      selected = names.join();
      return code + "\n" + iconRules(names);
    },
    handleHotUpdate({ file, server, modules }) {
      if (path.normalize(file) !== catalog && (!/\.tsx?$/.test(file) || usedIcons().join() === selected)) return;
      const css = server.moduleGraph.getModulesByFile(stylesheet.replaceAll("\\", "/"));
      if (css) return [...new Set([...modules, ...css])];
    },
  };
}
