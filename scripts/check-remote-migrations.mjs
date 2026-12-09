// Fail closed if the production schema does not have every migration from this commit.
import { readFile, readdir } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { checkBaselinePresence, checkMigrationHistory, checkOperatorSchema } from "./migration-integrity.mjs";
const operatorDigest = "856bb6117454e62e63736166eeb6fb2f74b3c20b008762e3d9db758c13b1d07d";
const schemaDigest = "421affd12d7f5816fc56b3549ae9c2b6c6379cb9b3b65159c0b5c1c090d64b7d";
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
  const trainingMigration = await readFile("migrations/0024_training_recommendations.sql", "utf8");
  const trainingTrigger = rows.find((row) => row.type === "trigger" && row.name === "training_lesson_facts");
  const normalize = (sql) => sql.replaceAll(/\s+/g, " ").trim().replace(/;$/, "");
  const wanted = trainingMigration.slice(trainingMigration.indexOf("CREATE TRIGGER training_lesson_facts"));
  if (!trainingTrigger || normalize(trainingTrigger.sql) !== normalize(wanted)) throw new Error("Production training lesson trigger does not match the approved migration; deploy stopped");
  checkOperatorSchema(rows.filter((row) => row !== trainingTrigger), schemaDigest);
}
console.log("Production migrations match this commit.");
