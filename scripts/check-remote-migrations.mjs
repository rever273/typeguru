// Fail closed if the production schema does not have every migration from this commit.
import { readdir } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { checkBaselinePresence, checkMigrationHistory, checkOperatorSchema } from "./migration-integrity.mjs";
const operatorDigest = "856bb6117454e62e63736166eeb6fb2f74b3c20b008762e3d9db758c13b1d07d";
const schemaDigest = "6b3921c37322ed4c99a909f689ef6a39f7cdaa2bc3e1a0e1b6f48ec7bf491d15";
const expected = (await readdir("migrations")).filter(name => /^[0-9]+.*\.sql$/.test(name)).sort();
const config = process.env.TYPEGURU_DEPLOY_CONFIG || "apps/web/dist/typeguru/wrangler.json";
function query(sql) {
  const result = spawnSync(process.execPath, ["node_modules/wrangler/bin/wrangler.js", "d1", "execute", "typeguru", "--remote", "--config", config, "--command", sql, "--json"], { encoding: "utf8", timeout: 30_000 });
  if (result.status !== 0) throw new Error("Could not verify production migrations");
  try { return JSON.parse(result.stdout)[0].results; } catch { throw new Error("Unexpected migration query response"); }
}
const applied = query("SELECT name FROM d1_migrations ORDER BY id").map((row) => row.name);
const hasBaseline = checkMigrationHistory(expected, applied, operatorDigest);
checkBaselinePresence(hasBaseline, process.env.TYPEGURU_OPERATOR_BASELINE || "required");
if (hasBaseline) {
  const rows = query("SELECT type,name,sql FROM sqlite_master WHERE type='trigger' OR (type='table' AND name='user')");
  checkOperatorSchema(rows, schemaDigest);
}
console.log("Production migrations match this commit.");
