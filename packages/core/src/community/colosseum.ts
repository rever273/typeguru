import type { MonumentCell } from "./index.js";
import { FILLED, hash, onWall, riseRot, Cells, island, SIDES } from "./cells.js";

/**
 * The Colosseum: an elliptic amphitheatre of four storeys (three arcades with Tuscan, then white columns, and a windowed attic under a
 * cornice), two vaulted corridors behind the facade, an inner arcade, a stepped cavea down to a marble podium and a sand arena. Whole, as it
 * stood in antiquity (D168, owner): no fallen side, the arena floor over the hypogeum, and the wooden masts of the velarium (the awning
 * drawn over the seats) standing round the top of the facade, its canvas drawn over the walls and the seats and open over the arena. The four gates on the axes lead under the seats straight to the arena. On an oval island with a paved square and cypresses.
 */
export function colosseum(): MonumentCell[] {
  const c = new Cells();
  const shore = island(c, CX, CZ, 36, 2.9, 1.22);
  // the island always holds the whole square with a strip of grass and a beach round it (the coast never cuts the paving)
  for (let x = CX - A - 9; x <= CX + A + 9; x++)
    for (let z = CZ - B - 9; z <= CZ + B + 9; z++) {
      const dx = x - CX;
      const dz = z - CZ;
      if (!inside(dx, dz, A + 9, B + 9) || shore(x, z) >= 3) continue;
      c.put(x, 0, z, inside(dx, dz, A + 7, B + 7) ? (hash(x, z, 29) < 0.18 ? "meadow" : "grass") : "sand");
    }
  const bays = arcadeBays();
  const span = A + 6;
  for (let x = CX - span; x <= CX + span; x++)
    for (let z = CZ - span; z <= CZ + span; z++) {
      const col = column(x, z);
      const { dx, dz, k } = col;
      if (k < 0) {
        // the square around it, travertine with a darker border
        if (inside(dx, dz, A + 5, B + 5)) {
          c.put(x, 1, z, inside(dx, dz, A + 4, B + 4) ? "paving_grey" : "cobble_pavers");
        }
        else if (shore(x, z) > 3.5 && hash(x, z, 5) < 0.04) c.put(x, 1, z, "pine_tree");
        continue;
      }
      // a floor of stone under the building (the island's grass stays outside it)
      c.put(x, 0, z, "stone");
      if (k === 0 || k === 3) arcade(c, col, bays.get(`${dx},${dz}`)!);
      else if (k <= 2) {
        // the corridors: a vaulted floor at each storey and the roof
        for (let s = 1; s <= 4; s++) c.put(x, 1 + s * STOREY - (s === 4 ? 1 : 0), z, "stone_bricks");
      } else if (k <= 12) cavea(c, col);
      else if (k === 13) podium(c, col);
      else {
        // the arena: a floor of sand level with the square outside (the hypogeum is hidden under it, as in the games)
        c.put(x, 0, z, "stone");
        c.put(x, 1, z, hash(x, z, 63) < 0.12 ? "red_sand" : "sand");
      }
    }
  // the velarium: a canvas drawn over the walls and the seats at the height of the masts' feet, open over the arena
  for (let x = CX - A; x <= CX + A; x++)
    for (let z = CZ - B; z <= CZ + B; z++) {
      const k = ringOf(x - CX, z - CZ);
      if (k >= 0 && k <= 13 && !c.has(x, TOP, z)) c.put(x, TOP, z, "canvas");
    }
  galleries(c);
  FILLED.colosseum = c.fillEnclosed(() => "stone");
  dressing(c, shore, span);
  return c.list(CX, CZ);
}

/** the centre of the arena, and the half axes of the facade's ellipse */
const CX = -5;
const CZ = -187;
const A = 33;
const B = 27;
/** the rows of a storey, and the row above the facade (its last row carries the cornice) */
const STOREY = 7;
const TOP = 4 * STOREY + 1;

const inside = (dx: number, dz: number, a: number, b: number) => (dx / a) ** 2 + (dz / b) ** 2 <= 1;
/** the row of the seats of ring k */
const seat = (k: number) => Math.round(26 - ((k - 4) * 18) / 8);

/** 0 the facade, 1-2 the corridors, 3 the inner arcade, 4-12 the cavea, 13 the podium, 14+ the arena; -1 outside */
const ringOf = (dx: number, dz: number): number => {
  if (!inside(dx, dz, A, B)) return -1;
  let k = 0;
  while (k < B - 1 && inside(dx, dz, A - k - 1, B - k - 1)) k++;
  return k;
};

/** a column of the building: its place from the centre, its ring and how pieces turn there */
interface Column {
  x: number;
  z: number;
  dx: number;
  dz: number;
  k: number;
  /** the turn of arches (they span across the outward normal) and of seats (they rise along it) */
  across: number;
  outward: number;
  /** on one of the axes, where the gates lead to the arena */
  gate: boolean;
  /** the side the facade's outer face looks to here */
  ox: number;
  oz: number;
}
function column(x: number, z: number): Column {
  const dx = x - CX;
  const dz = z - CZ;
  // the outward normal of the ellipse
  const nx = dx / (A * A);
  const nz = dz / (B * B);
  const alongZ = Math.abs(nz) > Math.abs(nx);
  return {
    x, z, dx, dz, k: ringOf(dx, dz),
    across: alongZ ? 0 : 1,
    outward: riseRot(nx, nz),
    gate: Math.abs(dx) <= 1 || Math.abs(dz) <= 1,
    ox: alongZ ? 0 : Math.sign(nx),
    oz: alongZ ? Math.sign(nz) : 0,
  };
}

/**
 * the bays of the two arcades (the facade and the inner one): each ring's cells in order round it, so piers and openings alternate one by
 * one (a bay number from the angle alone gave two piers or two openings side by side where the cells of the curve bunch up); the count
 * starts at the west gate, where an odd count's seam is hidden
 */
function arcadeBays(): Map<string, number> {
  const bays = new Map<string, number>();
  for (const k of [0, 3]) {
    const list: Array<{ key: string; t: number; r: number }> = [];
    for (let dx = -A; dx <= A; dx++)
      for (let dz = -B; dz <= B; dz++) if (ringOf(dx, dz) === k) list.push({ key: `${dx},${dz}`, t: Math.atan2(dz / B, dx / A), r: Math.hypot(dx / A, dz / B) });
    list.sort((a, b) => a.t - b.t || a.r - b.r);
    list.forEach((p, i) => bays.set(p.key, i));
  }
  return bays;
}

/** the facade or the inner arcade: a pier with a column every other cell, an arch over each opening, a solid band above; the attic has small windows */
function arcade(c: Cells, { x, z, dx, dz, k, across, gate, ox, oz }: Column, bay: number): void {
  const put = (y: number, type: string, rot = 0) => c.put(x, y, z, type, rot);
  const pier = bay % 2 === 0;
  const stone = k === 0 ? "travertine" : "limestone";
  const storeys = 4;
  for (let s = 0; s < storeys; s++) {
    const y0 = 1 + s * STOREY;
    for (let r = 0; r < STOREY; r++) {
      const y = y0 + r;
      if (s === 3 && k === 0) {
        // the attic of the facade: pilasters, square windows between them, red banners hanging outside it
        put(y, r === 3 && bay % 4 === 2 ? "window_white" : stone);
        if (r === 4 && bay % 12 === 6 && ringOf(dx + ox, dz + oz) < 0) c.put(x + ox, y, z + oz, "banner_red", riseRot(-ox, -oz));
        continue;
      }
      if (gate && s === 0) {
        // the gates on the axes: an opening as high as the other arches, three wide, leading through to the arena
        if (r === 5) put(y, "arch_stone", across);
        else if (r === 6) put(y, stone);
        continue;
      }
      if (pier) put(y, r >= 1 && r <= 4 ? (s === 0 ? "column_stone" : "column_white") : stone);
      else if (r === 5) put(y, "arch_stone", across);
      else if (r === 6 || (r === 0 && s > 0)) put(y, stone);
    }
  }
  // the cornice hangs on the outer face of the facade's top row (wall decor: the wall is behind it), never on the wall's top
  if (k === 0) {
    if (ringOf(dx + ox, dz + oz) < 0) c.put(x + ox, TOP - 1, z + oz, "cornice_stone", riseRot(-ox, -oz));
    // the velarium: a wooden mast on every eighth pier, standing on the top of the attic
    if (pier && bay % 8 === 0) for (let y = TOP; y < TOP + 5; y++) c.put(x, y, z, "oak_log");
  }
}

/**
 * the cavea: rows of stone seats rising outwards on a sloping vault (down to the next row in), and under it the substructure of
 * the real building: radial walls every ninth of a turn's fortieth, an annular wall with doorways half-way in, and a floor at each
 * storey of the arcades, so the galleries under the seats open on the inner arcade at every level (the row by the podium is solid)
 */
function cavea(c: Cells, { x, z, dx, dz, k, outward, gate }: Column): void {
  const h = seat(k);
  const under = k < 12 ? seat(k + 1) - 1 : 1;
  const sub = substructure(dx, dz, k);
  // the gates' passages run under the seats to the arena (open up to 4, vaulted above)
  for (let y = 1; y < h; y++) {
    if (gate && y <= 4) continue;
    if (y >= under || gate) c.put(x, y, z, y < h - 2 ? (gate && y === 5 ? "stone_bricks" : "stone") : k % 3 === 0 ? "limestone" : "stone_bricks");
    else if (sub.radial || (sub.annular && !(sub.door && y - level(y) < 3))) c.put(x, y, z, "travertine");
    else if (y === 8 || y === 15 || y === 22) c.put(x, y, z, "stone_bricks");
  }
  c.put(x, h, z, k === 12 ? "marble" : "stairs_stone", outward);
}

/** the podium round the arena, with the gates of the axes */
function podium(c: Cells, { x, z, across, gate }: Column): void {
  // the gates' passages come out on the arena floor
  for (let y = 1; y <= seat(12) - 2; y++) if (!(gate && y <= 4)) c.put(x, y, z, "marble");
  if (!gate) c.put(x, seat(12) - 1, z, "fence_iron", across);
}

/** the galleries under the seats: lanterns on the radial walls, barrels and crates of the games stored at their feet */
function galleries(c: Cells): void {
  for (let x = CX - A; x <= CX + A; x++)
    for (let z = CZ - B; z <= CZ + B; z++) {
      const k = ringOf(x - CX, z - CZ);
      if (k < 5 || k > 11) continue;
      for (const y of [1, 9, 16]) {
        if (c.has(x, y, z) || !c.has(x, y - 1, z) || c.has(x, y, z) || substructure(x - CX, z - CZ, k).radial) continue;
        const wall = SIDES.find(([dx, dz]) => c.typeAt(x + dx, y, z + dz) === "travertine");
        if (!wall) continue;
        const n = hash(x, z, 64 + y);
        if (n < 0.05 && !c.has(x, y + 2, z) && c.typeAt(x + wall[0], y + 2, z + wall[1]) === "travertine") c.put(x, y + 2, z, "wall_lantern", onWall(wall[0], wall[1]));
        else if (n > 0.93 && y === 1) c.put(x, y, z, n > 0.965 ? "barrel" : "wooden_crate");
      }
    }
}

/** torches round the square, a fountain and an obelisk at the ends of the island, flowers in the grass */
function dressing(c: Cells, shore: (x: number, z: number) => number, span: number): void {
  for (let x = CX - span - 8; x <= CX + span + 8; x++)
    for (let z = CZ - span; z <= CZ + span; z++) {
      const dx = x - CX;
      const dz = z - CZ;
      if (inside(dx, dz, A + 5, B + 5) && !inside(dx, dz, A + 4, B + 4)) {
        const t = Math.atan2(dz / B, dx / A);
        const step = Math.round((t + Math.PI) * 9);
        if (Math.abs((t + Math.PI) * 9 - step) < 0.12 && step % 2 === 0) c.dress(x, z, "torch");
      } else if (c.top(x, z) === 0 && shore(x, z) > 3) {
        const n = hash(x, z, 65);
        if (n < 0.04) c.dress(x, z, n < 0.02 ? "flowers_red" : "flowers_yellow");
        else if (n < 0.055) c.dress(x, z, "bush");
      }
    }
  for (const [x, type] of [[CX - A - 7, "fountain"], [CX + A + 7, "obelisk"]] as const) if (c.top(x, CZ) <= 1) c.dress(x, CZ, type);
}

/** the bottom row of the storey of the arcades a level belongs to (floors at 8, 15 and 22) */
const level = (y: number): number => (y < 8 ? 1 : y < 15 ? 9 : y < 22 ? 16 : 23);
/** where a cell under the seats of ring k stands: on a radial wall (40 round the building), on the annular wall (ring 8) and its doorways */
function substructure(dx: number, dz: number, k: number): { radial: boolean; annular: boolean; door: boolean } {
  const n = 40;
  const s = ((Math.atan2(dz / B, dx / A) + Math.PI) / (2 * Math.PI)) * n + 0.5;
  const arc = (2 * Math.PI * Math.hypot(dx, dz)) / n;
  return { radial: k <= 11 && Math.abs(s - Math.round(s)) * arc < 0.72, annular: k === 8, door: Math.abs(s - Math.floor(s) - 0.5) * arc < 1.05 };
}
