// Fail closed if the production schema does not have every migration from this commit.
import { readdir } from "node:fs/promises";
import { spawnSync } from "node:child_process";
const expected = (await readdir("migrations")).filter(name => /^[0-9]+.*\.sql$/.test(name)).sort();
const result = spawnSync(process.execPath, ["node_modules/wrangler/bin/wrangler.js", "d1", "execute", "typeguru", "--remote", "--config", "apps/web/dist/typeguru/wrangler.json", "--command", "SELECT name FROM d1_migrations ORDER BY id", "--json"], { encoding: "utf8" });
if (result.status !== 0) throw new Error("Could not verify production migrations");
let applied;
try { applied = JSON.parse(result.stdout)[0].results.map(row => row.name); } catch { throw new Error("Unexpected migration query response"); }
if (expected.length !== applied.length || expected.some((name, i) => name !== applied[i])) throw new Error("Production migrations do not match this commit; deploy stopped");
console.log("Production migrations match this commit.");
