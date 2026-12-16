// Writes the git-ignored .dev.vars for local development from the git-ignored .env, WITHOUT printing any value (only variable names).
//   node scripts/dev-vars.mjs                 write .dev.vars (keeps an existing BETTER_AUTH_SECRET)
//   node scripts/dev-vars.mjs --real-turnstile  copy the real Turnstile keys instead of Cloudflare's always-pass test keys
//   node scripts/dev-vars.mjs --check          only report which names are set in .dev.vars
// What it writes:
//   APP_ENV=development            turns on the mail sink (no real e-mail is sent locally) and the sink route
//   APP_URL                        the local dev origin (the Vite server of apps/web); the value from .env is for production
//   BETTER_AUTH_SECRET             freshly generated (32 random bytes) the first time, then kept
//   GOOGLE_CLIENT_ID/SECRET, RESEND_API_KEY, EMAIL_FROM   copied from .env
//   TURNSTILE_SITE_KEY/SECRET_KEY  Cloudflare's documented test keys (always pass, work on any host) unless --real-turnstile
// Note: when .dev.vars exists, Wrangler and the Cloudflare Vite plugin read it and ignore .env.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const envFile = path.join(root, ".env");
const devVars = path.join(root, ".dev.vars");
const DEV_ORIGIN = "http://127.0.0.1:5173";
// Cloudflare's documented Turnstile testing keys: https://developers.cloudflare.com/turnstile/troubleshooting/testing/
const TURNSTILE_TEST = { TURNSTILE_SITE_KEY: "1x00000000000000000000AA", TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA" };

function parse(file) {
  const out = {};
  if (!existsSync(file)) return out;
  for (const raw of readFileSync(file, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 1) continue;
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    out[line.slice(0, eq).trim()] = value;
  }
  return out;
}

const args = new Set(process.argv.slice(2));
const existing = parse(devVars);
if (args.has("--check")) {
  console.log(Object.keys(existing).map((k) => `${k}: ${existing[k] ? "set" : "EMPTY"}`).join("\n") || ".dev.vars does not exist");
  process.exit(0);
}
if (!existsSync(envFile)) {
  console.error("No .env file in the repository root: nothing to copy from. Create it from the owner's keys first.");
  process.exit(1);
}
const env = parse(envFile);
const vars = {
  APP_ENV: "development",
  APP_URL: DEV_ORIGIN,
  BETTER_AUTH_SECRET: existing.BETTER_AUTH_SECRET && existing.BETTER_AUTH_SECRET.length >= 32 ? existing.BETTER_AUTH_SECRET : randomBytes(32).toString("base64url"),
};
const copied = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "RESEND_API_KEY", "EMAIL_FROM"];
// the other sign-in providers are optional: copied when present, never reported missing
const optional = ["GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET", "DISCORD_CLIENT_ID", "DISCORD_CLIENT_SECRET", "FACEBOOK_CLIENT_ID", "FACEBOOK_CLIENT_SECRET", "TWITTER_CLIENT_ID", "TWITTER_CLIENT_SECRET"];
if (args.has("--real-turnstile")) copied.push("TURNSTILE_SITE_KEY", "TURNSTILE_SECRET_KEY");
else Object.assign(vars, TURNSTILE_TEST);
const missing = [];
for (const name of copied) {
  if (env[name]) vars[name] = env[name];
  else missing.push(name);
}
for (const name of optional) if (env[name]) vars[name] = env[name];
writeFileSync(devVars, `${Object.entries(vars).map(([k, v]) => `${k}=${v}`).join("\n")}\n`);
try {
  chmodSync(devVars, 0o600);
} catch {
  // not supported on every file system
}
console.log(`.dev.vars written with: ${Object.keys(vars).join(", ")}`);
if (missing.length) console.log(`not in .env (left out): ${missing.join(", ")}`);
console.log("Wrangler and the Vite plugin now read .dev.vars and ignore .env.");
