// One-off: renders the PNG icons and the social image from apps/web/public/brand/logo-mark.svg (run `npm run brand`, commit the outputs).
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

const og = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
<rect width="1200" height="630" fill="${BG}"/>
<svg x="110" y="165" width="300" height="300" viewBox="0 0 64 64">${inner}</svg>
<text x="450" y="330" font-family="Arial, Helvetica, sans-serif" font-size="128" font-weight="800" fill="#e6e9ef">Type<tspan fill="#8f6bff">Guru</tspan></text>
<text x="454" y="410" font-family="Arial, Helvetica, sans-serif" font-size="40" fill="#98a2b3">Learn touch typing, key by key.</text>
<text x="454" y="465" font-family="Arial, Helvetica, sans-serif" font-size="30" fill="#6ea8fe">Free, no sign-up needed.</text>
</svg>`;
writeFileSync(path.join(dir, "og-image.png"), render(og, 1200));
console.log("brand images written to", path.relative(process.cwd(), dir));
