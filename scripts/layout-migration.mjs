import { createHash } from "node:crypto";
import { readdirSync, readFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const migration = "0027_typing_profiles.sql";
// This optional extension is already permitted by the deployment schema check.
const operatorDigest = "856bb6117454e62e63736166eeb6fb2f74b3c20b008762e3d9db758c13b1d07d";
const root = fileURLToPath(new URL("../", import.meta.url));
const migrations = join(root, "migrations");

/** Table replacement drops attached triggers. Preserve any from the approved local extension. */
export function layoutExtensionTriggers() {
  const file = readdirSync(migrations).find((name) => createHash("sha256").update(name).digest("hex") === operatorDigest);
  if (!file) return [];
  const sql = readFileSync(join(migrations, file), "utf8");
  const triggers = sql.match(/^CREATE TRIGGER[^\n]*\bON leaderboard_lang\s*\n[\s\S]*?\bBEGIN\b[\s\S]*?\bEND;/gm) ?? [];
  if (triggers.length !== 2) throw new Error("Could not preserve the optional layout leaderboard triggers");
  return triggers;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const extra = layoutExtensionTriggers();
  const [mode, output] = process.argv.slice(2);
  if (mode === "--prepare") {
    if (!output) throw new Error("Pass an output path in a private folder");
    if (!extra.length) throw new Error("The approved operator extension must be present for a staged migration");
    writeFileSync(output, readFileSync(join(migrations, migration), "utf8") + "\n" + extra.join("\n"), { flag: "wx" });
  } else if (mode === "--local") {
    let config = join(root, "wrangler.jsonc");
    if (extra.length) {
      const parent = join(root, "var", "layout-migration");
      mkdirSync(parent, { recursive: true });
      const staged = mkdtempSync(join(parent, "run-"));
      const files = join(staged, "migrations");
      mkdirSync(files, { recursive: true });
      for (const name of readdirSync(migrations).filter((name) => /^\d+.*\.sql$/.test(name))) {
        const sql = readFileSync(join(migrations, name), "utf8");
        writeFileSync(join(files, name), name === migration ? sql + "\n" + extra.join("\n") : sql);
      }
      config = join(staged, "wrangler.jsonc");
      writeFileSync(config, readFileSync(join(root, "wrangler.jsonc"), "utf8"));
    }
    const result = spawnSync(process.execPath, [
      join(root, "node_modules/wrangler/bin/wrangler.js"), "d1", "migrations", "apply", "typeguru",
      "--config", config, "--local", "--persist-to", resolve(output ?? join(root, ".wrangler", "state")),
    ], { cwd: root, stdio: "inherit" });
    process.exitCode = result.status ?? 1;
  } else throw new Error("Use --local [state directory] or --prepare <output SQL file>");
}
