import type { MonumentCell } from "./index.js";
import { FILLED, hash, onWall, riseRot, Cells, island, SIDES } from "./cells.js";
import { babelV2 } from "./babel-v2.js";

/**
 * the levels production had built (D168, 2026-12-15) before the furnishing was corrected: they are taken from the deployed design
 * (babel-v2.ts, whose levels up to 3 are the first solid one) unchanged. Level 6 holds only the ceiling of the first hall, so nothing of the
 * corrected furnishing is lost; the margin keeps the cells already placed, and those placed until the release is live, where they were.
 */
export const BABEL_FROZEN_LEVELS = 6;

/**
 * The Tower of Babel: a round, stepped tower of nine tiers rising to the build limit, a stair ramp winding up around every tier, rows of
 * windows, battlements on each terrace and a golden-domed temple on top, on its own island with a paved square around it. Inside (D168,
 * 2026-12-15) every tier is a storey of rooms round an open well: a spiral stair climbs round a central pillar from the first hall to the
 * temple, an iron rail guards the well on every floor, ring and radial walls with doorways divide the floor into libraries with shelves up the
 * walls, scriptoria of desks and stools, storerooms of barrels and crates, lit by wall lanterns. A door from
 * the ramp opens into every storey. The plinth under the first hall (levels 1-3) is solid and the first hall (levels 4-5) keeps its first furnishing: production built them before.
 */
export function babel(): MonumentCell[] {
  const c = new Cells();
  for (const p of babelV2()) if (p.y <= BABEL_FROZEN_LEVELS) c.put(p.x, p.y, p.z, p.type, p.rot);
  for (const p of tower()) if (p.y > BABEL_FROZEN_LEVELS) c.put(p.x, p.y, p.z, p.type, p.rot);
  return c.list(CX, CZ);
}

const CX = -177;
const CZ = -152;
const TIERS = 9;
const H = 6;
const radius = (k: number) => 27 - 2.4 * k;
/** the well in the middle of every floor (the stair and its pillar inside it) and the rail round it */
const WELL = 3.5;
const RAIL = 4.5;
/** the eight cells round the pillar, in turn: the spiral stair climbs one a level */
const SPIRAL = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]] as const;

/** the floor of tier k's rooms and its rows of air (the first hall stands on the solid plinth, two rows high) */
const storey = (k: number): { floor: number; rows: number } => (k === 0 ? { floor: 3, rows: 2 } : { floor: k * H, rows: H - 1 });

interface Plan {
  /** the ring walls (radius) and, between them, the bands of rooms with their number of radial walls and their turn */
  rings: number[];
  bands: Array<{ a: number; b: number; n: number; off: number }>;
}
function plan(k: number): Plan {
  const inner = radius(k) - 1;
  const rings = inner - RAIL >= 14 ? [RAIL + (inner - RAIL) / 2] : [];
  const edges = [RAIL, ...rings, inner];
  const bands: Plan["bands"] = [];
  for (let i = 0; i + 1 < edges.length; i++) {
    const a = edges[i]!;
    const b = edges[i + 1]!;
    const mid = (a + b) / 2;
    bands.push({ a, b, n: b - a < 3 ? 0 : Math.max(3, Math.round((2 * Math.PI * mid) / 11)), off: 0.37 * k + 0.5 * i });
  }
  return { rings, bands };
}

/**
 * a cell on the rim of the disc of radius R: inside it with a neighbour (corners too) outside, so a round wall of such cells is closed
 * through its faces (a ring by distance alone leaves holes where its cells meet only by a corner)
 */
const rim = (dx: number, dz: number, R: number): boolean => {
  if (Math.hypot(dx, dz) > R) return false;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (Math.hypot(dx + i, dz + j) > R) return true;
  return false;
};
/** the wall of tier k: the ring of the first design, closed through its faces */
const tierWall = (k: number, dx: number, dz: number): boolean => {
  const d = Math.hypot(dx, dz);
  return (d <= radius(k) && d > radius(k) - 1) || rim(dx, dz, radius(k));
};

/** where a cell of tier k's floor lies: the well, the rail, a ring wall, a radial wall or a room (band, sector), with its doorway flags */
function place(k: number, dx: number, dz: number): { kind: "well" | "rail" | "ring" | "radial" | "room"; band: number; sector: number; door: boolean } {
  const p = plan(k);
  const d = Math.hypot(dx, dz);
  const th = Math.atan2(dz, dx);
  if (d <= WELL) return { kind: "well", band: -1, sector: -1, door: false };
  const turn = (th + Math.PI) / (2 * Math.PI);
  // the middle of a sector of band i is a doorway in the rail or the ring walls round it
  const nearMiddle = (i: number) => {
    const band = p.bands[i];
    if (!band || band.n === 0) return i === 0;
    const s = turn * band.n + band.off;
    const f = s - Math.floor(s) - 0.5;
    return Math.abs(f) * ((2 * Math.PI * d) / band.n) < 1.05;
  };
  if (d <= RAIL) return { kind: "rail", band: 0, sector: -1, door: nearMiddle(0) };
  for (let i = 0; i < p.rings.length; i++)
    if (Math.abs(d - p.rings[i]!) <= 0.5 || (d <= p.rings[i]! + 0.5 && rim(dx, dz, p.rings[i]! + 0.5))) return { kind: "ring", band: i, sector: -1, door: nearMiddle(i) || nearMiddle(i + 1) };
  const i = p.bands.findIndex((b) => d > b.a && d <= b.b);
  const band = p.bands[Math.max(0, i)]!;
  if (band.n === 0) return { kind: "room", band: i, sector: 0, door: false };
  const s = turn * band.n + band.off;
  const f = s - Math.round(s);
  const sector = ((Math.floor(s) % band.n) + band.n) % band.n;
  // half a cell and a little more either side of the line: a slanting wall stays closed through its faces
  if (Math.abs(f) * ((2 * Math.PI * d) / band.n) < 0.72) return { kind: "radial", band: i, sector, door: Math.abs(d - (band.a + band.b) / 2) <= 1 };
  return { kind: "room", band: i, sector, door: false };
}

/** the door of tier k from the ramp: the angle where the ramp passes just below its sill, and its rows */
function door(k: number): { th: number; rows: [number, number] } {
  const y0 = k * H + 1;
  // the ramp of a tier rises a level every sixth of a turn: the first hall's door is where it stands at the hall's floor (level 3), the
  // others where it starts, a step above the terrace
  if (k === 0) return { th: -Math.PI + 2 * Math.PI * (2.5 / H), rows: [4, 5] };
  return { th: -Math.PI + 2 * Math.PI * (0.5 / H), rows: [y0 + 1, y0 + 3] };
}
const angleGap = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

/** the room themes: libraries, storerooms and scriptoria */
type Theme = "library" | "store" | "scriptorium";
const theme = (k: number, band: number, sector: number): Theme => {
  const t = hash(k * 7 + band, sector, 77);
  return t < 0.5 ? "library" : t < 0.75 ? "store" : "scriptorium";
};

/** the whole tower as designed now, from the ground: babel() takes only the levels above the frozen plinth */
function tower(): MonumentCell[] {
  const c = new Cells();
  const shore = island(c, CX, CZ, 40, 1.7);
  const ring = (d: number, outer: number, inner: number) => d <= outer && d > inner;
  const span = Math.ceil(radius(0)) + 4;
  const top = TIERS * H + 1;
  for (let x = CX - span; x <= CX + span; x++)
    for (let z = CZ - span; z <= CZ + span; z++) {
      const d = Math.hypot(x - CX, z - CZ);
      const th = Math.atan2(z - CZ, x - CX);
      // the square around the foot of the tower
      if (d <= radius(0) + 3.5 && d > radius(0)) c.put(x, 1, z, hash(x, z, 9) < 0.5 ? "paving_grey" : "cobble_pavers");
      for (let k = 0; k < TIERS; k++) {
        const r = radius(k);
        const y0 = k * H + 1;
        const { floor, rows } = storey(k);
        const wall = tierWall(k, x - CX, z - CZ);
        if (d <= r - 1) {
          // the solid plinth under the first hall
          if (k === 0) for (let y = 1; y <= floor; y++) c.put(x, y, z, "stone");
          // the ceiling: the terrace outside the next tier, the next tier's floor inside it (the well stays open; the temple's floor on top)
          const ceiling = y0 + H - 1;
          const next = k < TIERS - 1 ? radius(k + 1) : 0;
          if (k === TIERS - 1) {
            if (d > 1.5) c.put(x, ceiling, z, "marble");
          } else if (d > next) c.put(x, ceiling, z, "sandstone");
          else if (d > next - 1) c.put(x, ceiling, z, "stone_bricks");
          else if (d > RAIL) c.put(x, ceiling, z, k % 2 ? "oak_planks" : "dark_planks");
          else if (d > WELL) c.put(x, ceiling, z, "marble");
          // the walls of the rooms
          const at = place(k, x - CX, z - CZ);
          const low = floor + 1;
          if (wall) {
            // the tier's wall, below
          } else if (at.kind === "rail" && !at.door) c.put(x, low, z, "fence_iron", Math.abs(Math.cos(th)) > Math.abs(Math.sin(th)) ? 1 : 0);
          else if (at.kind === "ring" || at.kind === "radial")
            for (let y = low; y < low + rows; y++) {
              if (at.door && y < low + Math.min(3, rows)) continue;
              c.put(x, y, z, at.kind === "ring" ? "stone_bricks" : k % 2 ? "limestone" : "sandstone");
            }
        }
        // the wall of the tier, with windows in its middle rows and the door from the ramp
        if (wall) {
          const dr = door(k);
          const doorway = angleGap(th, dr.th) * r <= 1.05;
          for (let y = y0; y < y0 + H; y++) {
            if (doorway && y >= dr.rows[0] && y <= dr.rows[1]) continue;
            const window = (y - y0 === 2 || y - y0 === 3) && Math.round((th + Math.PI) * r) % 4 === 0;
            c.put(x, y, z, window ? "window_wood" : (y - y0) % 3 === 0 ? "stone_bricks" : k % 2 ? "limestone" : "sandstone");
          }
        }
        // the battlements on the outer edge of the terrace
        if (k < TIERS - 1 && ring(d, r, r - 1) && hash(x, z, k) < 0.5) c.put(x, y0 + H, z, "battlement");
        // the ramp: one turn around the tier, from its foot to its terrace, on the terrace below (or the square)
        if (k > 0 || d > r) {
          const rr = r + 1;
          if (ring(d, rr + 0.5, rr - 0.5)) {
            const turn = (th + Math.PI) / (2 * Math.PI);
            const step = y0 + Math.min(H - 1, Math.floor(turn * H));
            const base = k === 0 ? 1 : y0 - 1;
            for (let y = base; y < step; y++) c.put(x, y, z, "stone_bricks");
            c.put(x, step, z, "stairs_sandstone", riseRot(-Math.sin(th), Math.cos(th)));
          }
        }
      }
    }
  doorSteps(c);
  spiralStair(c, top);
  temple(c, top);
  furnish(c);
  FILLED.babel = c.fillEnclosed(() => "stone");
  dressing(c, shore, span);
  return c.list(CX, CZ);
}

/** inside every door above the first hall a step down to the floor two levels below the sill */
function doorSteps(c: Cells): void {
  for (let k = 1; k < TIERS; k++) {
    const dr = door(k);
    const r = radius(k) - 1.5;
    const x = Math.round(CX + Math.cos(dr.th) * r);
    const z = Math.round(CZ + Math.sin(dr.th) * r);
    c.put(x, k * H + 1, z, "stairs_stone", riseRot(Math.cos(dr.th), Math.sin(dr.th)));
  }
}

/** the pillar in the well and the spiral stair round it, a step a level from the first hall's floor to the temple's (`top`) */
function spiralStair(c: Cells, top: number): void {
  for (let y = storey(0).floor + 1; y < top; y++) {
    c.put(CX, y, CZ, "stone_bricks");
    const i = y - storey(0).floor - 1;
    const [px, pz] = SPIRAL[i % 8]!;
    const [nx, nz] = SPIRAL[(i + 1) % 8]!;
    c.put(CX + px, y, CZ + pz, "stairs_stone", riseRot(nx - px, nz - pz));
    // a step on a corner of the pillar rests on a block under it, joined to the step before through a face
    if (px !== 0 && pz !== 0 && y > storey(0).floor + 1) c.put(CX + px, y - 1, CZ + pz, "stone_bricks");
  }
}

/** the temple on the roof: columns, a roof and a golden dome */
function temple(c: Cells, top: number): void {
  const roof = Math.ceil(radius(TIERS - 1));
  for (let x = CX - roof; x <= CX + roof; x++)
    for (let z = CZ - roof; z <= CZ + roof; z++) {
      const d = Math.hypot(x - CX, z - CZ);
      if (d <= 4.5 && d > 3.5 && (x + z) % 2 === 0) for (let y = top; y < top + 3; y++) c.put(x, y, z, "column_white");
      if (d <= 4.5) c.put(x, top + 3, z, "marble");
    }
  c.put(CX, top + 4, CZ, "dome_gold");
  for (const [dx, dz] of [[3, 0], [-3, 0], [0, 3], [0, -3]] as const) c.put(CX + dx, top + 4, CZ + dz, "spire_red");
  c.put(CX, top, CZ, "great_bell");
}

/**
 * the dressing: gardens of flowers and bushes on the terraces with a torch here and there, obelisks and torches round the square,
 * palms on the island
 */
function dressing(c: Cells, shore: (x: number, z: number) => number, span: number): void {
  for (let x = CX - span; x <= CX + span; x++)
    for (let z = CZ - span; z <= CZ + span; z++) {
      const d = Math.hypot(x - CX, z - CZ);
      const th = Math.atan2(z - CZ, x - CX);
      const n = hash(x, z, 61);
      for (let k = 0; k < TIERS - 1; k++)
        if (d <= radius(k) - 1.5 && d > radius(k + 1) + 1.6) {
          if (n < 0.05) c.dress(x, z, "flowers_red");
          else if (n < 0.1) c.dress(x, z, "flowers_yellow");
          else if (n < 0.14) c.dress(x, z, "bush");
          else if (n < 0.16) c.dress(x, z, "torch");
        }
      if (d <= radius(0) + 3.5 && d > radius(0) + 2.5) {
        const step = Math.round(((th + Math.PI) * 16) / Math.PI);
        if (Math.abs(((th + Math.PI) * 16) / Math.PI - step) < 0.08) c.dress(x, z, step % 8 === 0 ? "obelisk" : "torch");
      }
    }
  for (let x = CX - 48; x <= CX + 48; x++)
    for (let z = CZ - 48; z <= CZ + 48; z++)
      if (c.top(x, z) === 0 && shore(x, z) > 3) {
        const n = hash(x, z, 62);
        if (n < 0.03) c.dress(x, z, "palm_tree");
        else if (n < 0.045) c.dress(x, z, "flowers_yellow");
      }
}

const SOLID = new Set(["stone_bricks", "limestone", "sandstone", "window_wood"]);

/**
 * the rooms' furniture: shelves and lanterns on the walls, barrels and crates, desks and stools on the floors (never an
 * achievement's piece: those are earned)
 */
function furnish(c: Cells): void {
  for (let k = 0; k < TIERS; k++) {
    const { floor, rows } = storey(k);
    const low = floor + 1;
    const inner = radius(k) - 1;
    const span = Math.ceil(inner);
    for (let x = CX - span; x <= CX + span; x++)
      for (let z = CZ - span; z <= CZ + span; z++) {
        const d = Math.hypot(x - CX, z - CZ);
        if (d > inner || d <= RAIL || tierWall(k, x - CX, z - CZ)) continue;
        const at = place(k, x - CX, z - CZ);
        if (at.kind !== "room" || c.has(x, low, z) || !c.has(x, floor, z)) continue;
        // the wall next to this cell (a wall of the room, the tier's wall or a ring wall), if any
        const wall = SIDES.find(([dx, dz]) => SOLID.has(c.typeAt(x + dx, low, z + dz) ?? ""));
        const n = hash(x + 31 * k, z, 78);
        const kind = theme(k, at.band, at.sector);
        if (wall) {
          const [dx, dz] = wall;
          const rot = onWall(dx, dz);
          // never in front of a doorway: the cell across the wall line is a wall too
          // a bookcase: a wooden cabinet on the floor with the shelves of books above it on the wall (a shelf alone hangs on its wall like a
          // board, so every stack stands on a cabinet)
          if (kind === "library" && SOLID.has(c.typeAt(x + dx, low, z + dz) ?? "") && SOLID.has(c.typeAt(x + dx, low + 1, z + dz) ?? "")) {
            c.put(x, low, z, "oak_planks");
            for (let y = low + 1; y < low + Math.min(3, rows); y++) if (SOLID.has(c.typeAt(x + dx, y, z + dz) ?? "")) c.put(x, y, z, "bookshelf", rot);
          }
          if (kind === "store" && n < 0.45) c.put(x, low, z, n < 0.25 ? "barrel" : "wooden_crate");
          if (rows > 3 && n > 0.88 && SOLID.has(c.typeAt(x + dx, low + 3, z + dz) ?? "")) c.put(x, low + 3, z, "wall_lantern", rot);
        } else if (kind === "scriptorium" && n < 0.14) c.put(x, low, z, n < 0.08 ? "slab_wood" : "stairs_wood", Math.floor(n * 100) % 4);
        else if (kind === "library" && n < 0.04) c.put(x, low, z, "slab_wood");
      }
  }
}
