/** D211: the Lighthouse of Alexandria, the first community idea. */
import { Drawing, riseRot, type CommunityDesign } from "./draw.js";
import { SIDES4 } from "../world/grid.js";
import type { CommunityLand } from "../communityIdeas.js";

/** the cells of a shape that have a neighbour outside it (the wall) and those inside (the floor) */
function outline(inside: (x: number, z: number) => boolean, half: number): { wall: Array<[number, number]>; floor: Array<[number, number]> } {
  const wall: Array<[number, number]> = [];
  const floor: Array<[number, number]> = [];
  for (let x = -half; x <= half; x++)
    for (let z = -half; z <= half; z++) {
      if (!inside(x, z)) continue;
      if (inside(x + 1, z) && inside(x - 1, z) && inside(x, z + 1) && inside(x, z - 1)) floor.push([x, z]);
      else wall.push([x, z]);
    }
  return { wall, floor };
}

/**
 * A spiral ledge round the inside of a tower: the cells of the ring along the wall, once round, rising from `y0` to `y1`. A step up is a
 * stairs block turned along the way, a level stretch is a block of polished stone; every cell touches the wall, so it can be built in any order.
 * `door` is the ring cell in front of the entrance (left free); the walk starts after it and goes clockwise.
 */
function spiral(d: Drawing, ring: Array<[number, number]>, y0: number, y1: number, door: [number, number]): void {
  const turn = (c: [number, number]): number => Math.atan2(c[1], c[0]);
  const from = turn(door);
  const path = ring
    .filter(([x, z]) => x !== door[0] || z !== door[1])
    .map((c) => ({ c, a: (from - turn(c) + 4 * Math.PI) % (2 * Math.PI) }))
    .sort((p, q) => p.a - q.a)
    .map((p) => p.c);
  const level = (k: number): number => y0 + Math.floor((k * (y1 - y0)) / (path.length - 1));
  path.forEach(([x, z], k) => {
    const y = level(k);
    const [px, pz] = path[Math.max(0, k - 1)]!;
    const [nx, nz] = path[Math.min(path.length - 1, k + 1)]!;
    if (k === 0 || y > level(k - 1)) d.put(x, y, z, "stairs_stone", k === 0 ? riseRot(nx - x, nz - z) : riseRot(x - px, z - pz));
    else d.put(x, y, z, "polished_stone");
  });
}

/** the island the details stand on (about 29 x 19, sand and gravel at the shore, rocky ground under the tower, grass and meadow) */
function lighthouseIsland(): CommunityLand[] {
  const island: CommunityLand[] = [];
  for (let x = -14; x <= 14; x++)
    for (let z = -9; z <= 9; z++) {
      const r = Math.hypot(x / 14.5, z / 9.5) + 0.07 * Math.sin(x * 0.9) + 0.06 * Math.cos(z * 1.3 + x * 0.3);
      if (r > 1) continue;
      const podium = Math.abs(x) <= 8 && Math.abs(z) <= 8 && Math.abs(x) + Math.abs(z) <= 13;
      island.push({ x, z, type: r > 0.9 ? "sand" : r > 0.8 && (x + 2 * z) % 3 === 0 ? "gravel" : podium ? "rocky_ground" : (x * 7 + z * 13) % 5 === 0 ? "meadow" : "grass" });
    }
  // no stray bit of shore: a cell needs two land neighbours
  const has = new Set(island.map((l) => `${l.x},${l.z}`));
  const near = (l: CommunityLand): number => SIDES4.filter(([dx, dz]) => has.has(`${l.x + dx},${l.z + dz}`)).length;
  return island.filter((l) => near(l) >= 2);
}

/** the first tier: a square 11 wide, 14 high; a plinth of dressed stone, limestone above, lighter belts, corner posts */
function firstTier(d: Drawing): void {
  const H1 = 5;
  const square = outline((x, z) => Math.abs(x) <= H1 && Math.abs(z) <= H1, H1);
  for (let y = 1; y <= 14; y++)
    for (const [x, z] of square.wall) {
      const corner = Math.abs(x) === H1 && Math.abs(z) === H1;
      const belt = y === 5 || y === 10 || y === 14;
      d.put(x, y, z, corner || y <= 2 ? "stone_bricks" : belt ? "travertine" : "limestone");
    }
  // the floors: the roof of the tier, and a wooden floor at the belts (y = 5 and 10) over the middle, so there are a hall and two storeys
  for (const [x, z] of square.floor) d.put(x, 14, z, "limestone");
  for (const y of [5, 10]) for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) d.put(x, y, z, "parquet");
  // windows on the four faces, the door and its arch on the front (+z), three steps and two lamps before it
  for (const y of [3, 7, 12])
    for (const o of [-2, 2]) {
      d.put(o, y, H1, "window_wood");
      d.put(o, y, -H1, "window_wood");
      d.put(H1, y, o, "window_wood");
      d.put(-H1, y, o, "window_wood");
    }
  for (const y of [7, 12]) {
    d.put(0, y, -H1, "window_wood");
    d.put(H1, y, 0, "window_wood");
    d.put(-H1, y, 0, "window_wood");
  }
  d.put(0, 7, H1, "window_wood");
  d.put(0, 1, H1, "door_wood", 0);
  d.put(0, 2, H1, "arch_stone", 0);
  for (const x of [-1, 0, 1]) d.put(x, 1, H1 + 1, "stairs_stone", 0);
  // a railing round the top of the first tier, a column and a torch on each corner
  for (let k = -H1 + 1; k <= H1 - 1; k++) {
    d.put(k, 15, H1, "fence_iron", 0);
    d.put(k, 15, -H1, "fence_iron", 0);
    d.put(H1, 15, k, "fence_iron", 1);
    d.put(-H1, 15, k, "fence_iron", 1);
  }
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      d.put(sx * H1, 15, sz * H1, "column_white");
      d.put(sx * H1, 16, sz * H1, "torch");
    }
}

/** inside: the stair winds up along the wall (the cell before the door stays free), the hall has a fireplace and seats, the storeys a bed and a study */
function insideFirstTier(d: Drawing): void {
  const ring1: Array<[number, number]> = [];
  for (let x = -4; x <= 4; x++) for (let z = -4; z <= 4; z++) if (Math.max(Math.abs(x), Math.abs(z)) === 4) ring1.push([x, z]);
  spiral(d, ring1, 1, 14, [0, 4]);
  // a post in each inner corner carries every floor, so the floors read as resting on something
  for (const sx of [-3, 3])
    for (const sz of [-3, 3]) for (const y of [1, 2, 3, 4, 6, 7, 8, 9, 11, 12, 13]) d.put(sx, y, sz, "column_white");
  d.put(0, 1, -3, "fireplace", 2);
  d.put(-2, 1, -2, "armchair", 3);
  d.put(2, 1, -2, "armchair", 1);
  d.put(0, 1, 0, "dining_table");
  d.put(-1, 1, 0, "chair", 3);
  d.put(1, 1, 0, "chair", 1);
  d.put(-3, 1, 1, "floor_lamp");
  d.put(3, 1, 1, "houseplant");
  d.put(3, 1, -1, "barrel");
  d.put(-3, 1, -1, "wooden_crate");
  d.put(-3, 6, 0, "bed", 2);
  d.put(3, 6, 0, "wardrobe", 2);
  d.put(2, 6, 2, "floor_lamp");
  d.put(0, 6, 0, "dining_table");
  d.put(0, 6, 1, "chair", 0);
  d.put(-3, 11, 0, "wardrobe", 2);
  d.put(0, 11, 0, "dining_table");
  d.put(-1, 11, 0, "armchair", 3);
  d.put(2, 11, 2, "sofa", 0);
  d.put(-2, 11, 2, "houseplant");
  d.put(2, 11, -2, "floor_lamp");
}

/** the second tier: an octagon 7 wide, 8 high, a lighter stone, a belt of dressed stone at its foot and head; a door from the terrace */
function secondTier(d: Drawing): void {
  const octagon = outline((x, z) => Math.abs(x) <= 3 && Math.abs(z) <= 3 && Math.abs(x) + Math.abs(z) <= 4, 3);
  for (let y = 15; y <= 22; y++)
    for (const [x, z] of octagon.wall) d.put(x, y, z, y === 15 || y === 22 ? "stone_bricks" : "travertine");
  for (const [x, z] of octagon.floor) d.put(x, 22, z, "travertine");
  for (const [x, z] of [[0, -3], [3, 0], [-3, 0]] as Array<[number, number]>) {
    d.put(x, 18, z, "window_wood");
    d.put(x, 20, z, "window_wood");
  }
  d.put(0, 18, 3, "window_wood");
  d.put(0, 15, 3, "door_wood", 0);
  d.put(0, 16, 3, "arch_stone", 0);
  const ring2 = octagon.floor.filter(([x, z]) => SIDES4.some(([dx, dz]) => octagon.wall.some(([wx, wz]) => wx === x + dx && wz === z + dz)));
  spiral(d, ring2, 15, 22, [0, 2]);
  d.put(0, 15, 0, "dining_table");
  d.put(-1, 15, 0, "chair", 3);
  d.put(1, 15, 0, "chair", 1);
  d.put(0, 15, -1, "floor_lamp");
}

/** the third tier: round, 5 wide, 6 high, white marble, with a gallery round its top; a door from the roof of the second */
function thirdTier(d: Drawing): void {
  const round = outline((x, z) => Math.abs(x) <= 2 && Math.abs(z) <= 2 && Math.abs(x) + Math.abs(z) <= 3, 2);
  for (let y = 23; y <= 28; y++) for (const [x, z] of round.wall) d.put(x, y, z, y === 23 || y === 28 ? "stone_bricks" : "marble");
  for (const [x, z] of round.floor) d.put(x, 28, z, "marble");
  for (const [x, z] of [[0, -2], [2, 0], [-2, 0]] as Array<[number, number]>) d.put(x, 25, z, "window_white");
  d.put(0, 25, 2, "window_white");
  d.put(0, 23, 2, "door_wood", 0);
  d.put(0, 24, 2, "arch_stone", 0);
  const ring3 = round.floor.filter(([x, z]) => Math.max(Math.abs(x), Math.abs(z)) === 1);
  spiral(d, ring3, 23, 28, [0, 1]);
  d.put(0, 23, 0, "floor_lamp");
  for (const [x, z] of round.wall) if (Math.abs(x) === 2 || Math.abs(z) === 2) d.put(x, 29, z, "fence_iron", Math.abs(x) === 2 ? 1 : 0);
}

/** the lantern: a glass cage with the fire inside, a marble roof, a column, the dome and a flame on the very top */
function lantern(d: Drawing): void {
  for (const [x, z] of [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]] as Array<[number, number]>) {
    d.put(x, 29, z, "glass_block");
    d.put(x, 30, z, "glass_block");
  }
  d.put(0, 29, 0, "fireplace", 2);
  for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z++) d.put(x, 31, z, "marble");
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as Array<[number, number]>) d.put(x, 32, z, "column_white");
  d.put(0, 32, 0, "column_white");
  d.put(0, 33, 0, "dome_marble");
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as Array<[number, number]>) d.put(x, 33, z, "torch");
}

/** what stands on the island round the tower */
function grounds(d: Drawing, land: readonly CommunityLand[]): void {
  const onLand = new Set(land.map((l) => `${l.x},${l.z}`));
  /** puts a block only where the island is (the edge of the terrace may reach the sea) */
  const ground = (x: number, y: number, z: number, type: string, rot = 0): void => {
    if (onLand.has(`${x},${z}`)) d.put(x, y, z, type, rot);
  };
  // the island: a terrace wall round the tower (a gate in front with two pillars and a lintel), a path to the shore, lamps, benches,
  // palms, bushes, a well and boulders at the shore
  for (let k = -7; k <= 7; k++)
    for (const [x, z] of [[k, 7], [k, -7], [7, k], [-7, k]] as Array<[number, number]>) {
      if (z === 7 && Math.abs(x) <= 1) continue;
      ground(x, 1, z, "stone_bricks");
      if (Math.abs(x) === 7 && Math.abs(z) === 7) ground(x, 2, z, "column_white");
      else if ((x + z) % 2 === 0) ground(x, 2, z, "fence_iron", z === 7 || z === -7 ? 0 : 1);
    }
  for (const sx of [-2, 2]) for (let y = 1; y <= 4; y++) ground(sx, y, 7, "column_white");
  for (const sx of [-2, 2]) ground(sx, 5, 7, "torch");
  for (let z = 6; z <= 9; z++) for (const x of [-1, 0, 1]) if (z > 6) ground(x, 1, z, "cobble_pavers");
  for (const x of [-3, 3]) {
    ground(x, 1, 6, "street_lamp");
    ground(x, 1, 8, "street_lamp");
    ground(x * 2, 1, 6, "bench", x < 0 ? 2 : 2);
  }
  for (const [x, z] of [[-11, -3], [11, 2], [-9, 6], [10, -5], [12, 5]] as Array<[number, number]>) ground(x, 1, z, "palm_tree");
  for (const [x, z] of [[-8, -6], [9, 6], [-11, 2], [8, -7], [-6, 8], [6, -8]] as Array<[number, number]>) ground(x, 1, z, "bush");
  ground(-9, 1, 3, "water_well");
  for (const [x, z] of [[-12, 0], [12, -1], [0, -9], [-5, 9], [4, 9]] as Array<[number, number]>) ground(x, 1, z, "boulder");
  for (const [x, z] of [[-10, 5], [10, 4], [-4, -8], [5, -8]] as Array<[number, number]>) ground(x, 1, z, "flower_bed");
  ground(0, 1, -8, "anchor");
}

/**
 * The Lighthouse of Alexandria (the Pharos): a tall square tower with a hall, two storeys and a spiral stair inside, an octagonal middle tier
 * and a round upper tier with their own stairs and rooms, a lantern with a fire and a crown on top, on a small island with a walled terrace,
 * a gate, a path, palms and a well. Walls are one block thick; every floor is a block that the next level stands on. Everything uses ordinary
 * blocks that nobody has to unlock.
 */
export function lighthouse(): CommunityDesign {
  const d = new Drawing();
  const land = lighthouseIsland();
  firstTier(d);
  insideFirstTier(d);
  secondTier(d);
  thirdTier(d);
  lantern(d);
  grounds(d, land);
  return { blocks: d.blocks(), island: land };
}
