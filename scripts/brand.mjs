// One-off: renders the PNG icons from apps/web/public/brand/logo-mark.svg (run `npm run brand`, commit the outputs).
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "apps", "web", "public", "brand");
const mark = readFileSync(path.join(dir, "logo-mark.svg"), "utf8");
const inner = mark.replace(/^[\s\S]*?<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
const BG = "#0f1218";

const render = (svg, width) => new Resvg(svg, { fitTo: { mode: "width", value: width }, font: { loadSystemFonts: true, defaultFontFamily: "Arial" } }).render().asPng();
/** the mark on the app background, with a margin (for icons that must not be transparent) */
const padded = (size, share) => {
  const s = size * share;
  const o = (size - s) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><rect width="${size}" height="${size}" fill="${BG}"/><svg x="${o}" y="${o}" width="${s}" height="${s}" viewBox="0 0 64 64">${inner}</svg></svg>`;
};

// the small-size variant (keycap fills the square, large TG) is drawn separately in favicon.svg
writeFileSync(path.join(dir, "favicon-32.png"), render(readFileSync(path.join(dir, "favicon.svg"), "utf8"), 32));
writeFileSync(path.join(dir, "apple-touch-icon.png"), render(padded(180, 0.78), 180));
writeFileSync(path.join(dir, "icon-192.png"), render(padded(192, 0.72), 192));
writeFileSync(path.join(dir, "icon-512.png"), render(padded(512, 0.72), 512));

// og-image.png (the share picture) is made from the current logo by scripts/share-image.mjs
console.log("brand images written to", path.relative(process.cwd(), dir));
