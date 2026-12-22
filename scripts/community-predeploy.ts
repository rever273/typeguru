// Run right before deploying migration 0062: asks production, with SELECTs only, the conditions under which the migration adds each place
// (community-guards.ts) and prints the answer per place. Writes nothing.
//   npx tsx scripts/community-predeploy.ts
// Reads CLOUDFLARE_API_TOKEN from .env (never printed) and the database id from docs/internal/data/seo/report.mjs.
import { readFileSync } from "node:fs";
import { COMMUNITY_BLUEPRINTS } from "../packages/core/src/communityIdeas.js";
import { placeConditions, sagradaConditions } from "./community-guards.js";

const read = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const token = /^CLOUDFLARE_API_TOKEN\s*=\s*"?([^"\r\n]+)/m.exec(read(".env"))?.[1];
const database = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/.exec(read("docs/internal/data/seo/report.mjs"))?.[0];
if (!token || !database) throw new Error("Needs CLOUDFLARE_API_TOKEN in .env and the database id in docs/internal/data/seo/report.mjs");
const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
const api = "https://api.cloudflare.com/client/v4/accounts";
const account = ((await (await fetch(api, { headers })).json()) as { result?: Array<{ id: string }> }).result?.[0]?.id;
if (!account) throw new Error("The token reaches no account");

async function holds(condition: string): Promise<boolean> {
  const sql = `SELECT CASE WHEN ${condition} THEN 1 ELSE 0 END AS ok`;
  const res = (await (await fetch(`${api}/${account}/d1/database/${database}/query`, { method: "POST", headers, body: JSON.stringify({ sql }) })).json()) as { success: boolean; errors?: unknown; result: Array<{ results: Array<{ ok: number }> }> };
  if (!res.success) throw new Error(JSON.stringify(res.errors));
  return res.result[0]!.results[0]!.ok === 1;
}

const places: Array<[string, Array<[string, string]>]> = [
  ...COMMUNITY_BLUEPRINTS.filter((b) => b.id !== "lighthouse").map((b): [string, Array<[string, string]>] => [b.id, placeConditions(b.id)]),
  ["sagrada_familia", sagradaConditions()],
];
for (const [place, parts] of places) {
  const failed: string[] = [];
  for (const [name, condition] of parts) if (!(await holds(condition))) failed.push(name);
  console.log(`${place}: ${failed.length ? `WOULD BE BLOCKED (not true: ${failed.join(", ")})` : "ok"}`);
}
