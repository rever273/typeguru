// Draws apps/web/public/brand/og-image.png (the picture of a shared link, 1200x630) from the current logo files, with a headless browser.
// Run: node scripts/share-image.mjs [path to Edge or Chrome]. When the picture changes, raise the ?v= of it in apps/web/index.html.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const brand = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "apps", "web", "public", "brand");
const browser = process.argv[2] ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const image = (name) => `data:image/webp;base64,${readFileSync(path.join(brand, name)).toString("base64")}`;
const html = `<!doctype html><meta charset="utf-8"><style>
html, body { margin: 0; width: 1200px; height: 630px; overflow: hidden; background: #0f1218; font-family: Arial, Helvetica, sans-serif; }
body { display: flex; align-items: center; justify-content: center; gap: 56px; }
.mark { width: 330px; height: 330px; object-fit: contain; }
.words { width: 640px; }
.words img { display: block; width: 100%; }
p { margin: 30px 0 0; font-size: 42px; color: #c5cddb; }
small { display: block; margin-top: 18px; font-size: 32px; color: #6ea8fe; }
</style><img class="mark" src="${image("logo.webp")}"><div class="words"><img src="${image("logo-text.webp")}"><p>Learn touch typing, key by key.</p><small>Free, no sign-up needed.</small></div>`;

const dir = mkdtempSync(path.join(tmpdir(), "tg-share-"));
const page = path.join(dir, "share.html");
writeFileSync(page, html);
const out = path.join(brand, "og-image.png");
const result = spawnSync(browser, ["--headless=new", "--mute-audio", "--hide-scrollbars", "--force-device-scale-factor=1", `--user-data-dir=${path.join(dir, "profile")}`, "--window-size=1200,630", `--screenshot=${out}`, `file:///${page.replaceAll("\\", "/")}`], { stdio: "ignore", timeout: 60000 });
try {
  rmSync(dir, { recursive: true, force: true });
} catch {
  /* the browser may still hold its profile for a moment */
}
if (result.status !== 0) throw new Error("The browser did not draw the picture");
console.log("written", path.relative(process.cwd(), out));
