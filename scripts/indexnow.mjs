// Tells the search engines that use IndexNow (Bing, Yandex, Seznam, Naver) that the public pages changed. Run after a release.
import { readFileSync } from "node:fs";
const key = "112997d40e72f8ed9f29c8c1de3fdc38";
const urls = [...readFileSync("apps/web/public/sitemap.xml", "utf8").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
const response = await fetch("https://api.indexnow.org/indexnow", { method: "POST", headers: { "content-type": "application/json; charset=utf-8" }, body: JSON.stringify({ host: "typeguru.org", key, keyLocation: `https://typeguru.org/${key}.txt`, urlList: urls }), signal: AbortSignal.timeout(30000) });
console.log(response.status, response.statusText, `(${urls.length} URLs)`);
if (!response.ok) process.exitCode = 1;
