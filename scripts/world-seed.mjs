// TypeWorld (D126) dev fixture: builds a synthetic town in the LOCAL database through the real rules (every block is an ordinary
// world_actions insert, so the triggers check and apply it). Never for production: there is no --remote here.
//   node scripts/world-seed.mjs town          the visual acceptance scene (beach, streets, houses, park, hill)
//   node scripts/world-seed.mjs blocks 10000  a dense synthetic city with about that many blocks (performance checks)
//   node scripts/world-seed.mjs reset         empties the world (local only)
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const [mode = "town", arg] = process.argv.slice(2);
const OWNER = "dev-world-seed";
const actions = [];
const land = new Set();
const key = (x, z) => `${x},${z}`;

/** land in rings from the centre, so every new cell touches an earlier one on a side */
function island(cells) {
  const want = new Map(cells.map(([x, z, type]) => [key(x, z), type]));
  const queue = [[0, 0]];
  const seen = new Set([key(0, 0)]);
  while (queue.length) {
    const [x, z] = queue.shift();
    const type = want.get(key(x, z));
    if (!type) continue;
    actions.push(["build", x, 0, z, type, 0]);
    land.add(key(x, z));
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const k = key(x + dx, z + dz);
      if (!seen.has(k) && want.has(k)) {
        seen.add(k);
        queue.push([x + dx, z + dz]);
      }
    }
  }
}
const put = (x, y, z, type, rot = 0) => actions.push(["build", x, y, z, type, rot]);

function town() {
  const cells = [];
  for (let x = -26; x <= 26; x++) {
    for (let z = -22; z <= 22; z++) {
      const r = Math.hypot(x / 26, z / 22) + 0.08 * Math.sin(x * 0.7) * Math.cos(z * 0.5);
      if (r > 1) continue;
      cells.push([x, z, r > 0.86 ? "sand" : x > 12 && z < -6 ? "rocky_ground" : "grass"]);
    }
  }
  island(cells);
  const isLand = (x, z) => land.has(key(x, z));
  // streets: one along x at z = 0, one along z at x = 0, sidewalks beside them, a crossing at the junction
  for (let x = -18; x <= 18; x++) {
    if (!isLand(x, 0)) continue;
    put(x, 1, 0, x === 0 ? "asphalt" : Math.abs(x) <= 2 ? "crosswalk" : "asphalt_line", 1);
    for (const z of [-1, 1]) if (x !== 0) put(x, 1, z, "asphalt", 0);
    for (const z of [-2, 2]) if (Math.abs(x) > 1 && isLand(x, z)) put(x, 1, z, "sidewalk");
  }
  for (let z = -16; z <= 16; z++) {
    if (Math.abs(z) <= 1 || !isLand(0, z)) continue;
    put(0, 1, z, Math.abs(z) <= 3 ? "crosswalk" : "asphalt_line", 0);
    for (const x of [-1, 1]) put(x, 1, z, "asphalt");
    for (const x of [-2, 2]) if (Math.abs(z) > 2) put(x, 1, z, "sidewalk");
  }
  // houses
  const house = (x0, z0, w, d, h, wall, roof, door) => {
    for (let y = 1; y <= h; y++) {
      for (let x = x0; x < x0 + w; x++) {
        for (let z = z0; z < z0 + d; z++) {
          const edge = x === x0 || x === x0 + w - 1 || z === z0 || z === z0 + d - 1;
          if (!edge) continue;
          const corner = (x === x0 || x === x0 + w - 1) && (z === z0 || z === z0 + d - 1);
          if (y === 1 && z === z0 + d - 1 && x === x0 + Math.floor(w / 2)) put(x, y, z, door, 0);
          else if (y === 2 && !corner && (x + z) % 2 === 0) put(x, y, z, "window_white");
          else put(x, y, z, wall);
        }
      }
    }
    // a pitched roof: rows rising from both long sides, the gable filled under it
    for (let i = 0; i < Math.ceil(d / 2); i++) {
      const y = h + 1 + i;
      if (i > 0) for (let z = z0 + i; z <= z0 + d - 1 - i; z++) for (let x = x0; x < x0 + w; x++) put(x, y - 1, z, x === x0 || x === x0 + w - 1 ? wall : "oak_planks");
      for (let x = x0; x < x0 + w; x++) {
        const front = z0 + d - 1 - i;
        const back = z0 + i;
        if (front === back) put(x, y, front, "slab_wood");
        else {
          put(x, y, front, roof, 0);
          put(x, y, back, roof, 2);
        }
      }
    }
  };
  house(-12, -9, 5, 5, 3, "red_brick", "roof_red", "door_wood");
  house(-5, -9, 4, 5, 2, "plaster_cream", "roof_slate", "door_red");
  house(4, -9, 6, 5, 4, "white_brick", "roof_blue", "door_glass");
  house(4, 4, 5, 5, 2, "half_timber", "roof_thatch", "door_wood");
  // a tower
  for (let y = 1; y <= 7; y++) for (const [x, z] of [[-11, 5], [-10, 5], [-11, 6], [-10, 6]]) put(x, y, z, y === 7 ? "stone_bricks" : "cobblestone");
  for (const [x, z] of [[-11, 5], [-10, 5], [-11, 6], [-10, 6]]) put(x, 8, z, "fence_iron", 0);
  // park: trees, flowers, lamps, a bench, a hedge, paths
  const park = [[-8, 6, "oak_tree"], [-6, 9, "pine_tree"], [-4, 6, "cherry_tree"], [-8, 11, "birch_tree"], [-5, 12, "oak_tree"], [-3, 10, "flowers_red"], [-7, 8, "flowers_yellow"], [-3, 7, "bush"], [-6, 5, "street_lamp"], [-3, 4, "street_lamp"], [-5, 7, "bench"]];
  for (const [x, z, t] of park) if (isLand(x, z)) put(x, 1, z, t, t === "bench" ? 1 : 0);
  for (let x = -9; x <= -3; x++) if (isLand(x, 3)) put(x, 1, 3, "hedge");
  for (let z = 4; z <= 12; z++) if (isLand(-6, z) && z !== 5 && z !== 9) put(-6, 1, z, "garden_path");
  // a rocky hill
  for (let x = 14; x <= 21; x++) for (let z = -16; z <= -8; z++) {
    if (!isLand(x, z)) continue;
    const h = Math.max(0, Math.round(4 - Math.hypot(x - 17.5, z - 12) * 0.9));
    for (let y = 1; y <= h; y++) put(x, y, z, y === h ? "moss" : y > 2 ? "stone" : "rocky_ground");
  }
  // beach: palms and a pier
  for (const [x, z] of [[-20, 12], [20, 10], [-18, -14], [10, 17]]) if (isLand(x, z)) put(x, 1, z, "palm_tree");
  for (const [x, z] of [[24, 0], [23, 0]]) if (isLand(x, z)) put(x, 1, z, "slab_wood");
}

function city(target) {
  // a square island with about a third of the blocks as land, the rest as towers of four columns on a 3-cell grid
  const side = Math.max(8, Math.round(Math.sqrt(target / 3)));
  const half = Math.floor(side / 2);
  const cells = [];
  for (let x = -half; x <= half; x++) for (let z = -half; z <= half; z++) cells.push([x, z, (x + z) % 7 === 0 ? "sand" : "grass"]);
  island(cells);
  const types = ["red_brick", "plaster_white", "concrete", "white_brick", "plaster_blue", "yellow_brick", "dark_brick", "glass_block", "stone_bricks", "oak_planks"];
  const spots = [];
  for (let x = -half + 1; x < half; x += 3) for (let z = -half + 1; z < half; z += 3) spots.push([x, z]);
  const mean = Math.max(1, (target - actions.length) / (4 * spots.length));
  let n = actions.length;
  for (const [x, z] of spots) {
    const h = Math.min(60, Math.max(1, Math.round(mean * (0.5 + (Math.abs(x * 31 + z * 17) % 10) / 10))));
    const type = types[Math.abs(x * 7 + z * 3) % types.length];
    for (let y = 1; y <= h && n < target; y++) for (const [dx, dz] of [[0, 0], [1, 0], [0, 1], [1, 1]]) if (n < target) (put(x + dx, y, z + dz, y === h ? "roof_tiles" : type), n++);
  }
}

if (mode === "town") town();
else if (mode === "blocks") city(Number(arg) || 1000);
else if (mode !== "reset") throw new Error("mode: town | blocks N | reset");

// the same rules as the trigger (packages/core placementError), so the file never stops on a refused insert
const taken = new Set();
const has = (x, y, z) => taken.has(`${x},${y},${z}`);
let groundCount = 0;
const valid = actions.filter(([, x, y, z]) => {
  if (has(x, y, z)) return false;
  let ok;
  if (groundCount === 0) ok = x === 0 && y === 0 && z === 0;
  else if (y === 0) ok = has(x + 1, 0, z) || has(x - 1, 0, z) || has(x, 0, z + 1) || has(x, 0, z - 1);
  else ok = has(x, 0, z) && (y === 1 || has(x, y - 1, z) || has(x, y + 1, z) || has(x + 1, y, z) || has(x - 1, y, z) || has(x, y, z + 1) || has(x, y, z - 1));
  if (!ok) return false;
  taken.add(`${x},${y},${z}`);
  if (y === 0) groundCount++;
  return true;
});
if (valid.length < actions.length) console.log(`skipped ${actions.length - valid.length} blocks that the rules refuse`);
actions.length = 0;
actions.push(...valid);
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const lines = [];
if (mode === "reset") {
  // a local reset bypasses the append-only log on purpose (dev only): drop and refill the world tables' rows
  lines.push("DROP TRIGGER IF EXISTS world_actions_no_delete;", "DELETE FROM world_actions;", "DELETE FROM world_blocks;", "DELETE FROM world_chunks;", "DELETE FROM sqlite_sequence WHERE name = 'world_actions';");
  lines.push("UPDATE world_meta SET revision = 0, land = 0, blocks = 0, builders = 0, built_total = 0, destroyed_total = 0 WHERE id = 1;");
  lines.push("DELETE FROM world_wallet WHERE owner_id = " + q(OWNER) + ";");
  lines.push("CREATE TRIGGER world_actions_no_delete BEFORE DELETE ON world_actions BEGIN SELECT RAISE(ABORT, 'world_actions is append-only'); END;");
} else {
  const cost = 1_000_000_000;
  lines.push(`INSERT INTO world_wallet(owner_id, balance, earned, updated_at) VALUES (${q(OWNER)}, ${cost}, ${cost}, '2026-12-01T00:00:00.000Z') ON CONFLICT(owner_id) DO UPDATE SET balance = ${cost};`);
  const start = Date.parse("2026-12-01T00:00:00Z");
  actions.forEach(([kind, x, y, z, type, rot], i) => {
    const ms = start + i * 300;
    const price = 10;
    lines.push(`INSERT OR IGNORE INTO world_actions(owner_id, request_id, kind, x, y, z, cx, cz, type, rot, price, created_at, created_ms) SELECT ${q(OWNER)}, ${q(`seed-${mode}-${i}`)}, ${q(kind)}, ${x}, ${y}, ${z}, ${Math.floor(x / 16)}, ${Math.floor(z / 16)}, ${q(type)}, ${rot}, ${price}, ${q(new Date(ms).toISOString())}, ${ms} WHERE NOT EXISTS (SELECT 1 FROM world_blocks WHERE x = ${x} AND y = ${y} AND z = ${z});`);
  });
}
const dir = mkdtempSync(path.join(tmpdir(), "tg-world-"));
const file = path.join(dir, "seed.sql");
writeFileSync(file, lines.join("\n"));
console.log(`${mode}: ${actions.length} actions`);
const r = spawnSync(process.execPath, ["node_modules/wrangler/bin/wrangler.js", "d1", "execute", "typeguru", "--local", "--file", file], { stdio: "inherit" });
process.exit(r.status ?? 1);
