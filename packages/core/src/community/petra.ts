import type { MonumentCell } from "./index.js";
import { hash, riseRot, Cells, island } from "./cells.js";
import { PETRA } from "./petra-data.js";

/**
 * Petra, the owner's own build (a rock face with the Treasury carved in it), cell by cell as it was made, solid rock inside, on a desert
 * island of red sand with a natural coastline. South of its court runs a colonnaded street of the Nabataean city (D168): a red paved way
 * between two rows of columns under a sandstone architrave, shops with doors and awnings behind the walks, and a gate to a square with a
 * fountain and palms by the sea.
 */
export function petra(): MonumentCell[] {
  const c = new Cells();
  const cx = PETRA.x0 + 17;
  const cz = PETRA.z0 + 12;
  const shore = island(c, cx, cz, 20, 4.1, 1.3, (inland, n) => (inland < 2.5 ? "sand" : n < 0.15 ? "rocky_ground" : n < 0.35 ? "sand" : "red_sand"));
  // the street's land: a rounded tongue south of the court, with a beach round it
  const tx = PETRA.x0 + 16.5;
  const tz = PETRA.z0 + 38;
  for (let x = Math.floor(tx - 15); x <= Math.ceil(tx + 15); x++)
    for (let z = tz - 20; z <= tz + 20; z++) {
      const d = ((x - tx) / 14) ** 4 + ((z - tz) / 19) ** 4;
      if (d > 1 || shore(x, z) >= 2.5) continue;
      c.put(x, 0, z, d > 0.62 ? "sand" : hash(x, z, 67) < 0.3 ? "sand" : "red_sand");
    }
  const v = (i: number) => PETRA.cells.charCodeAt(i) - 48;
  for (let i = 0; i < PETRA.cells.length; i += 5) c.put(PETRA.x0 + v(i), v(i + 2), PETRA.z0 + v(i + 1), PETRA.types[v(i + 3)]!, v(i + 4));
  street(c);
  c.fillEnclosed(() => "red_sandstone");
  // an oasis on the desert island: palms by the water, cacti, boulders and a dead tree inland (never on the owner's build)
  for (let x = cx - 40; x <= cx + 40; x++)
    for (let z = cz - 32; z <= cz + 46; z++) {
      if (x >= PETRA.x0 - 1 && x <= PETRA.x0 + 34 && z >= PETRA.z0 - 1 && z <= PETRA.z0 + 25) continue;
      if (c.top(x, z) !== 0) continue;
      const n = hash(x, z, 66);
      if (n < 0.06) c.dress(x, z, "palm_tree");
      else if (n < 0.08) c.dress(x, z, "cactus");
      else if (n < 0.095) c.dress(x, z, "boulder");
      else if (n < 0.1) c.dress(x, z, "dead_tree");
    }
  return c.list(cx, cz);
}

/** the colonnaded street, its shops, the gate and the square (on the tongue of land south of the court) */
function street(c: Cells): void {
  const L = PETRA.x0 + 14; // the paved way, L..R
  const R = PETRA.x0 + 19;
  const z0 = PETRA.z0 + 25;
  const z1 = z0 + 17;
  for (let z = z0; z <= z1; z++) {
    for (let x = L; x <= R; x++) c.put(x, 1, z, "paving_red");
    for (const [col, walk, shop, out] of [
      [L - 1, [L - 3, L - 2], [L - 6, L - 4], 1],
      [R + 1, [R + 2, R + 3], [R + 4, R + 6], -1],
    ] as const) {
      // the colonnade: a column on every other cell, the architrave over the row, a torch on it now and then
      if ((z - z0) % 2 === 0) for (let y = 1; y <= 3; y++) c.put(col, y, z, "column_white");
      else c.put(col, 1, z, "terracotta_floor");
      c.put(col, 4, z, "sandstone");
      if ((z - z0) % 6 === 3) c.put(col, 5, z, "torch");
      for (let x = walk[0]; x <= walk[1]; x++) c.put(x, 1, z, "terracotta_floor");
      // the shops: solid sandstone, four long with an alley between, a door and an awning to the walk
      const k = (z - z0) % 5;
      const front = out === 1 ? shop[1] : shop[0];
      for (let x = shop[0]; x <= shop[1]; x++) {
        if (k === 4) {
          c.put(x, 1, z, "terracotta_floor");
          continue;
        }
        for (let y = 1; y <= 3; y++) c.put(x, y, z, x === front && y === 1 && k === 1 ? "door_wood" : "sandstone", x === front && y === 1 && k === 1 ? 1 : 0);
        c.put(x, 4, z, "red_sandstone");
      }
      if (k === 2 && Math.floor((z - z0) / 5) % 2 === (out === 1 ? 0 : 1)) c.put(front + out, 3, z, out === 1 ? "awning_red" : "awning_green", riseRot(-out, 0));
    }
  }
  // the gate: two piers, an arch over the way and a sandstone band above, then the square with a fountain and a palm at each corner
  const g = z1 + 1;
  for (const x of [L - 1, R + 1]) for (let y = 1; y <= 5; y++) c.put(x, y, g, "sandstone");
  for (let x = L; x <= R; x++) {
    c.put(x, 4, g, "arch_stone", 0);
    c.put(x, 5, g, "sandstone");
  }
  for (let z = g; z <= g + 8; z++)
    for (let x = L - 6; x <= R + 6; x++) if (!c.has(x, 1, z)) c.put(x, 1, z, z === g || z === g + 8 || x === L - 6 || x === R + 6 ? "terracotta_floor" : "paving_red");
  c.dress(Math.round((L + R) / 2), g + 4, "fountain");
  for (const [x, z] of [[L - 8, g + 1], [R + 8, g + 1], [L - 8, g + 7], [R + 8, g + 7]] as const) if (c.top(x, z) === 0) c.put(x, 1, z, "palm_tree");
}
