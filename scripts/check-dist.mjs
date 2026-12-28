// Fails the build when a file that looks like a secret ended up in the public assets (dist/client), or when a page carries the Zod library
// (the browser uses plain values only: packages/contracts/src/values.ts).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const client = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "apps", "web", "dist", "client");
const bad = [];
const zod = [];
const walk = (dir) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/^(\.dev\.vars|\.env)/i.test(e.name)) bad.push(path.relative(client, p));
    else if (e.name.endsWith(".js") && readFileSync(p, "utf8").includes("ZodError")) zod.push(path.relative(client, p));
  }
};
if (!existsSync(client)) {
  console.error("check-dist: dist/client is missing");
  process.exit(1);
}
walk(client);
if (bad.length) {
  console.error("check-dist: secret-looking files in the public assets: " + bad.join(", "));
  process.exit(1);
}
if (zod.length) {
  console.error("check-dist: Zod is in the page: " + zod.join(", ") + " (import plain values from contracts/src/values.ts)");
  process.exit(1);
}
console.log("check-dist: no .dev.vars or .env files in dist/client");
