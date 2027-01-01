// Looks for the first 6 characters of every secret of .env / .dev.vars in the files that could be committed or shared (tracked and
// untracked-but-not-ignored files, plus docs/internal), and prints ONLY "found" / "not found" per variable name (with file paths, never values).
//   node scripts/check-secrets.mjs        exit code 1 when anything is found
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SECRET_NAMES = ["BETTER_AUTH_SECRET", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET", "DISCORD_CLIENT_ID", "DISCORD_CLIENT_SECRET", "FACEBOOK_CLIENT_ID", "FACEBOOK_CLIENT_SECRET", "TWITTER_CLIENT_ID", "TWITTER_CLIENT_SECRET", "RESEND_API_KEY", "TURNSTILE_SITE_KEY", "TURNSTILE_SECRET_KEY"];
// Cloudflare's documented test keys are public and used on purpose
const PUBLIC_TEST = new Set(["1x00000000000000000000AA", "1x0000000000000000000000000000000AA"]);

function parse(file) {
  const out = {};
  if (!existsSync(file)) return out;
  for (const raw of readFileSync(file, "utf8").split(/\r?\n/)) {
    const eq = raw.indexOf("=");
    if (eq < 1 || raw.trim().startsWith("#")) continue;
    out[raw.slice(0, eq).trim()] = raw.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
  }
  return out;
}

const values = {};
for (const file of [".env", ".dev.vars"]) for (const [k, v] of Object.entries(parse(path.join(root, file)))) if (v) (values[k] ??= new Set()).add(v);
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).split("\0").filter(Boolean);
const files = new Set([...git("ls-files", "-z", "-co", "--exclude-standard"), ...git("ls-files", "-z", "-o", "--", "docs/internal")]);
const SKIP = /\.(png|jpe?g|gif|ico|woff2?|ttf|eot|wav|mp3|data|pdf|zip|gz)$/i;

const texts = [];
for (const f of files) {
  const full = path.join(root, f);
  if (SKIP.test(f) || !existsSync(full) || statSync(full).size > 5_000_000) continue;
  texts.push([f, readFileSync(full, "utf8")]);
}

let any = false;
// also whatever else the files hold under the name of a secret (the scripts' own API keys and tokens)
for (const name of new Set([...SECRET_NAMES, ...Object.keys(values).filter((n) => /(SECRET|TOKEN|KEY|PASSWORD|CLIENT_ID)$/.test(n))])) {
  const candidates = [...(values[name] ?? [])].filter((v) => !PUBLIC_TEST.has(v) && v.length >= 8);
  if (!candidates.length) {
    console.log(`${name}: not set (nothing to look for)`);
    continue;
  }
  const hits = new Set();
  for (const value of candidates) for (const [f, t] of texts) if (t.includes(value.slice(0, 6))) hits.add(f);
  console.log(`${name}: ${hits.size ? `FOUND in ${[...hits].join(", ")}` : "not found"}`);
  if (hits.size) any = true;
}
process.exit(any ? 1 : 0);
