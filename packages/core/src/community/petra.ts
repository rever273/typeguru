import type { MonumentCell } from "./index.js";
import { FILLED, hash, onWall, riseRot, Cells, island, SIDES } from "./cells.js";
import { PETRA } from "./petra-data.js";

/**
 * Petra, the owner's own build (a rock face with the Treasury carved in it), cell by cell as it was made, solid rock inside, on a desert
 * island of red sand with a natural coastline. South of its court runs a colonnaded street of the Nabataean city (D168): a red paved way
 * between two rows of columns under a sandstone architrave, shops with doors and awnings behind the walks, and a gate to a square with a
 * fountain and palms by the sea. Inside the rock (D168, 2026-12-15), as in the real Treasury, the dark doorways of the portico open: the great
 * door on a high hall cut into the rock with a chest at its back, each side door on a burial chamber with two sarcophagi; only rock no one
 * sees from outside is cut, so the face of the owner's build stays as it was made.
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
  const shops = street(c);
  FILLED.petra = c.fillEnclosed(() => "red_sandstone", (x, y, z) => shops.has(`${x},${y},${z}`));
  chambers(c);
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
function street(c: Cells): Set<string> {
  // the rooms of the shops, behind their closed doors
  const rooms = new Set<string>();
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
        // a shop is a room behind its door: walls round a counter, a barrel or a crate of wares
        const inside = x === (shop[0] + shop[1]) / 2 && (k === 1 || k === 2);
        for (let y = 1; y <= 3; y++) {
          if (inside && y <= 2) {
            rooms.add(`${x},${y},${z}`);
            if (y === 1 && k === 2) c.put(x, y, z, hash(x, z, 68) < 0.5 ? "barrel" : "wooden_crate");
            continue;
          }
          c.put(x, y, z, x === front && y === 1 && k === 1 ? "door_wood" : "sandstone", x === front && y === 1 && k === 1 ? 1 : 0);
        }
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
  return rooms;
}

/**
 * The rooms behind the portico's three doors (owner's cells in Petra's own coordinates): the doors' black panels are opened, and inside
 * each box every cell no open air touches is cut away (a cell seen from outside stays).
 */
const DOORS = [
  { x: [15, 18], z: [10, 10], y: [3, 10] },
  { x: [11, 12], z: [12, 12], y: [4, 8] },
  { x: [21, 22], z: [12, 12], y: [4, 8] },
] as const;
const ROOMS = [
  { x: [12, 21], z: [4, 9], y: [3, 12] },
  { x: [6, 12], z: [9, 11], y: [4, 9] },
  { x: [21, 27], z: [9, 11], y: [4, 9] },
] as const;
function chambers(c: Cells): void {
  const X = PETRA.x0;
  const Z = PETRA.z0;
  const cut: Array<[number, number, number]> = [];
  for (const r of ROOMS)
    for (let x = X + r.x[0]; x <= X + r.x[1]; x++)
      for (let z = Z + r.z[0]; z <= Z + r.z[1]; z++)
        for (let y = r.y[0]; y <= r.y[1]; y++)
          if (c.has(x, y, z) && SIDES.every(([dx, dz]) => c.has(x + dx, y, z + dz)) && c.has(x, y + 1, z) && c.has(x, y - 1, z)) cut.push([x, y, z]);
  for (const [x, y, z] of cut) c.remove(x, y, z);
  for (const d of DOORS)
    for (let x = X + d.x[0]; x <= X + d.x[1]; x++)
      for (let z = Z + d.z[0]; z <= Z + d.z[1]; z++) for (let y = d.y[0]; y <= d.y[1]; y++) if (c.typeAt(x, y, z) === "color_black") c.remove(x, y, z);
  // the hall: a chest at the back, a lantern on each side wall; the side chambers: two sarcophagi of black marble along the back
  const furnish = (x: number, y: number, z: number, type: string, rot = 0) => {
    if (!c.has(x, y, z) && c.has(x, y - 1, z)) c.put(x, y, z, type, rot);
  };
  furnish(X + 16, 3, Z + 4, "treasure_chest");
  for (const [x, dx] of [[12, -1], [21, 1]] as const) if (c.has(X + x + dx, 7, Z + 7) && !c.has(X + x, 7, Z + 7)) c.put(X + x, 7, Z + 7, "wall_lantern", onWall(dx, 0));
  for (const x0 of [7, 22]) for (const x of [x0, x0 + 3]) for (const dx of [0, 1]) furnish(X + x + dx, 4, Z + 9, "black_marble");
}
