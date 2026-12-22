/**
 * D215: the finish of a building somebody started and left round (-13, -36): a concrete ground hall with a curved north-east side, five blocks
 * high. It grows into a twisting tower: the storey above repeats the old plan, then three oval storeys each turn a little further than the one
 * below, so every floor plate leaves a balcony or a terrace on another side; a glass lantern and a copper crown on top. Inside: stairs from
 * floor to floor and rooms; outside: a stair up the west wall to the front door. What stands there is part of the design, block for block.
 */
import { columns, Drawing, isEdge, riseRot, type CommunityDesign } from "./draw.js";
import { SAIL_LAND, SAIL_STANDING, SAIL_TYPES } from "./sailTower.data.js";

const key = (x: number, z: number): string => `${x},${z}`;
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
/** the design stays on the columns the building stands in (world x -21..-6, z -43..-29) */
const inPlot = (x: number, z: number): boolean => x >= -8 && x <= 7 && z >= -7 && z <= 7;

export function sailTower(): CommunityDesign {
  const d = new Drawing();
  const land = SAIL_LAND.map(([x, , z, t]) => ({ x, z, type: SAIL_TYPES[t]! }));
  // the old plan: everything the walls of the fifth level close in
  const ringCells = new Set(SAIL_STANDING.filter(([, y]) => y === 5).map(([x, , z]) => key(x, z)));
  const outside = new Set<string>();
  const stack: Array<[number, number]> = [[-10, -10]];
  while (stack.length) {
    const [x, z] = stack.pop()!;
    if (Math.abs(x) > 10 || Math.abs(z) > 10 || outside.has(key(x, z)) || ringCells.has(key(x, z))) continue;
    outside.add(key(x, z));
    for (const [dx, dz] of SIDES) stack.push([x + dx, z + dz]);
  }
  const old = columns(8, 8, (x, z) => !outside.has(key(x, z)));
  const oldSet = new Set(old.map(([x, z]) => key(x, z)));

  /** an oval storey: half axes a and b, turned by `deg` */
  const oval = (a: number, b: number, deg: number): Array<[number, number]> => {
    const c = Math.cos((deg * Math.PI) / 180);
    const s = Math.sin((deg * Math.PI) / 180);
    return columns(8, 8, (x, z) => inPlot(x, z) && Math.abs(((x + 0.5) * c + z * s) / a) ** 2.6 + Math.abs((-(x + 0.5) * s + z * c) / b) ** 2.6 <= 1);
  };
  const plans = [old, oval(6.6, 5, 25), oval(6, 4.4, 70), oval(5.2, 3.8, 115)];
  const floors = [6, 10, 14, 18, 22];

  // floor plates: the storey above and below together, with a lip of one cell that makes the balconies
  floors.forEach((y, k) => {
    const under = plans[Math.max(0, k - 1)]!;
    const over = plans[Math.min(plans.length - 1, k)]!;
    const set = new Set([...under, ...over].map(([x, z]) => key(x, z)));
    if (k > 0) for (const [x, z] of [...under, ...over]) for (const [dx, dz] of SIDES) if (inPlot(x + dx, z + dz)) set.add(key(x + dx, z + dz));
    const overSet = new Set((k < plans.length ? plans[k]! : []).map(([x, z]) => key(x, z)));
    for (const k2 of set) {
      const [x, z] = k2.split(",").map(Number) as [number, number];
      d.put(x, y, z, overSet.has(k2) && !isEdge(overSet, x, z) ? "oak_planks" : "color_white");
      // a railing round every open edge of the plate
      if (isEdge(set, x, z) && !(overSet.has(k2))) d.put(x, y + 1, z, (x + z) % 3 === 0 ? "column_white" : "fence_iron", Math.abs(x) > Math.abs(z) ? 1 : 0);
    }
  });

  // the walls: concrete piers, long glass between them
  plans.forEach((plan, k) => {
    const set = new Set(plan.map(([x, z]) => key(x, z)));
    for (const [x, z] of plan) {
      if (!isEdge(set, x, z)) continue;
      const pier = (((x * 2 + z * 3) % 5) + 5) % 5 === 0;
      const turned = Math.abs(x) > Math.abs(z) ? 1 : 0;
      const y = floors[k]!;
      d.put(x, y + 1, z, "concrete_panel");
      d.put(x, y + 2, z, pier ? "concrete_panel" : "glass_pane", pier ? 0 : turned);
      d.put(x, y + 3, z, pier ? "concrete_panel" : "glass_pane", pier ? 0 : turned);
    }
    // a glass door to the terrace on the front of each upper storey
    if (k > 0) {
      const front = plan.filter(([x]) => x === 0).reduce((best, c) => (c[1] > best ? c[1] : best), -99);
      d.put(0, floors[k]! + 1, front, "door_glass");
      d.put(0, floors[k]! + 2, front, "arch_stone");
    }
  });

  // the crown: a glass lantern, a copper roof and its spire
  const lantern = columns(3, 3, (x, z) => Math.hypot(x + 0.5, z) <= 3);
  const lanternSet = new Set(lantern.map(([x, z]) => key(x, z)));
  for (const [x, z] of lantern) if (isEdge(lanternSet, x, z)) d.put(x, 23, z, "glass_block");
  d.put(0, 23, 0, "color_yellow");
  for (const [x, z] of lantern) d.put(x, 24, z, "verdigris");
  d.put(0, 25, 0, "dome_marble");

  // stairs inside, floor to floor: along the east wall of the old hall, then a short flight in the middle of each storey
  for (let k = 0; k < 4; k++) {
    for (let h = 2; h < 2 + k; h++) d.put(4, h, 4 - k, "oak_planks");
    d.put(4, 2 + k, 4 - k, "stairs_wood", riseRot(0, -1));
  }
  for (const z of [3, 2, 1]) d.del(4, 6, z);
  floors.slice(0, 4).forEach((y, k) => {
    const dir = k % 2 === 0 ? 1 : -1;
    const z = k % 2 === 0 ? -1 : 1;
    for (let s = 0; s < 3; s++) {
      const x = dir * (s - 1);
      for (let h = y + 1; h < y + 1 + s; h++) d.put(x, h, z, "oak_planks");
      d.put(x, y + 1 + s, z, "stairs_wood", riseRot(dir, 0));
    }
    for (const s of [1, 2]) d.del(dir * (s - 1), y + 4, z);
  });
  // the front door: a stair up the west wall to a landing at the first floor
  for (let k = 0; k < 5; k++) d.put(-8, 2 + k, 3 - k, "stairs_stone", riseRot(0, -1));
  d.put(-8, 6, -2, "color_white");
  d.put(-8, 7, -2, "wall_lantern", riseRot(1, 0));
  d.put(-7, 7, -2, "door_wood", 1);
  d.put(-7, 8, -2, "arch_stone", 1);
  d.del(-8, 7, -2);
  d.put(-8, 7, -3, "fence_iron", 1);

  // rooms: the ground hall (on its slate floor), then a room on every storey
  for (const [x, z, t, r] of [[-3, -2, "sofa", 0], [-3, 0, "dining_table", 0], [-4, 0, "chair", 3], [-2, 0, "chair", 1], [0, -3, "fireplace", 2], [2, 3, "houseplant", 0], [-5, 3, "floor_lamp", 0], [-5, -3, "houseplant", 0], [0, 3, "armchair", 2]] as const) d.put(x, 2, z, t, r);
  for (const [x, y, z, t, r] of [
    [-4, 7, 3, "bed", 0], [-3, 7, 3, "floor_lamp", 0], [-4, 7, 1, "wardrobe", 3], [2, 7, 2, "dining_table", 0], [2, 7, 3, "chair", 0], [-4, 7, -3, "houseplant", 0],
    [-3, 11, -2, "sofa", 0], [2, 11, 1, "dining_table", 0], [2, 11, 2, "chair", 0], [-2, 11, 2, "floor_lamp", 0],
    [0, 15, -2, "armchair", 0], [-2, 15, -1, "dining_table", 0], [1, 15, 2, "houseplant", 0],
    [-2, 19, -1, "armchair", 3], [1, 19, 0, "floor_lamp", 0],
  ] as const) d.fill(x, y, z, t, r);

  // flowers and a light on the terraces
  for (const [x, y, z] of [[-6, 11, -1], [5, 15, 1], [-4, 19, 2], [3, 23, 1]] as const) if (d.has(x, y - 1, z)) d.fill(x, y, z, "houseplant", 0);

  // what stands there already stays exactly as it is
  for (const [x, y, z, t, r] of SAIL_STANDING) d.put(x, y, z, SAIL_TYPES[t]!, r);
  return { blocks: d.blocks(), island: land };
}
