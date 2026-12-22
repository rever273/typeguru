/**
 * D221: a road bridge like Tower Bridge that cars use. The road is three cells wide and lies on real ground at street level the whole way: it
 * leaves the ring road's island (+z), passes under both Gothic towers and turns on the city's side (-z) to the west, where the city's street
 * ends. On each side runs a pavement; the towers stand astride the road on their piers, with the two high walkways between them and the
 * chains coming down to the small towers at the ends. The river is the sea itself.
 */
import type { CommunityLand } from "../communityIdeas.js";
import { columns, Drawing, plant, type CommunityDesign } from "./draw.js";

/** the towers' centres and the small towers at the ends of the chains, along z */
const TOWERS = [-8, 8] as const;
const ENDS = [-19, 19] as const;
/** the last row of the bridge lies on the ring road's shore, which is there already; so are two cells at the end of the city's street */
const SHORE = 21;
const THERE: ReadonlyArray<readonly [number, number]> = [...[-2, -1, 0, 1, 2].map((x) => [x, SHORE] as const), [-8, -23], [-8, -22]];

export function towerBridge(): CommunityDesign {
  const d = new Drawing();
  // the road: over the bridge along z, then round the corner to the west; white dashes in the middle lane, pavements beside it
  for (let z = -24; z <= SHORE; z++) {
    for (let x = -1; x <= 1; x++) d.put(x, 1, z, x === 0 && z > -21 ? "asphalt_line" : "asphalt");
    d.put(2, 1, z, "paving_grey", 1);
    if (z > -22) d.put(-2, 1, z, "paving_grey", 3);
  }
  for (let x = -8; x <= -2; x++) {
    for (let z = -24; z <= -22; z++) d.put(x, 1, z, z === -23 ? "asphalt_line" : "asphalt", z === -23 ? 1 : 0);
    d.put(x, 1, -21, "paving_grey", 0);
  }
  for (let x = -8; x <= 2; x++) d.put(x, 1, -25, "paving_grey", 2);
  for (const x of [-1, 0, 1]) d.put(x, 1, -20, "crosswalk", 2);

  for (const c of TOWERS) {
    // the pier: stone up to the road, with a pointed nose up and down the stream
    for (const [x, z] of columns(9, 4, (x, z) => Math.abs(x) >= 3 && Math.abs(x) + Math.max(0, Math.abs(z) - 1) <= 9 && Math.abs(z) <= 4)) d.put(x, 1, c + z, Math.abs(x) > 6 || Math.abs(z) === 4 ? "stone_masonry" : "limestone");
    // the shaft: two legs beside the road, joined above the archway
    for (let y = 2; y <= 21; y++)
      for (let x = -5; x <= 5; x++)
        for (let z = -3; z <= 3; z++) {
          const leg = Math.abs(x) >= 3;
          if (y <= 7 && !leg) continue;
          const wall = Math.abs(x) === 5 || Math.abs(z) === 3 || (y <= 7 && Math.abs(x) === 3);
          if (y === 8 || y === 15) d.put(x, y, c + z, wall ? "limestone" : "oak_planks");
          else if (wall) d.put(x, y, c + z, y === 21 ? "limestone" : "stone_bricks");
        }
    // the pointed arch over the road
    for (const s of [-3, 3]) {
      for (const x of [-2, 2]) (d.put(x, 7, c + s, "limestone"), d.put(x, 6, c + s, "arch_stone"));
      for (let x = -1; x <= 1; x++) d.put(x, 7, c + s, "arch_stone");
    }
    // windows: tall Gothic groups on the faces over the road, pairs on the river sides
    for (const [y0, y1] of [[10, 13], [17, 19]] as const)
      for (let y = y0; y <= y1; y++) {
        for (const s of [-3, 3]) for (const x of [-3, -1, 0, 1, 3]) d.put(x, y, c + s, "window_white");
        for (const s of [-5, 5]) for (const z of [-1, 1]) d.put(s, y, c + z, "window_white", 1);
      }
    for (const s of [-5, 5]) for (const y of [4, 5]) d.put(s, y, c, "window_white", 1);
    for (const s of [-1, 1]) d.put(3 * s, 2, c, "door_wood", 1);
    // the four round corner turrets with their spires
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        for (let y = 2; y <= 24; y++) for (const [x, z] of [[5, 3], [6, 3], [5, 4]] as const) if (y < 24 || x + z === 8) d.put(sx * x, y, c + sz * z, y === 8 || y === 15 || y === 21 ? "stone_masonry" : "limestone");
        d.put(sx * 5, 25, c + sz * 3, "spire_slate");
        for (const [x, z] of [[6, 3], [5, 4]] as const) d.put(sx * x, 24, c + sz * z, "battlement");
      }
    // the steep slate roof, a gable over each face, the gilded top
    for (let k = 0; k <= 8; k++)
      for (const [x, z] of columns(5, 3, (x, z) => Math.abs(x) <= 4 - Math.floor(k / 2) && Math.abs(z) <= 3 - Math.floor(k * 0.4))) d.fill(x, 22 + k, c + z, "slate_tiles");
    for (const s of [-3, 3]) for (const [x, y] of [[-1, 22], [0, 22], [1, 22], [0, 23]] as const) d.put(x, y, c + s, y === 22 && x === 0 ? "window_white" : "limestone");
    d.put(0, 31, c, "color_yellow");
    d.put(0, 32, c, "torch");
    d.put(-3, 9, c - 1, "dining_table");
    d.put(3, 16, c + 1, "floor_lamp");
  }

  // the high walkways between the towers: blue girders, windows, a white roof
  for (let z = -4; z <= 4; z++)
    for (const s of [-1, 1])
      for (const x of [2, 3]) {
        d.fill(s * x, 16, z, "color_blue");
        if (x === 3 || Math.abs(z) === 4) d.fill(s * x, 17, z, "window_white", 1);
        d.fill(s * x, 18, z, "color_white");
      }
  // the blue parapets, broken by white posts, and the hangers and chains over them
  const parapet = (z: number): void => {
    for (const x of [-3, 3]) d.fill(x, 1, z, z % 3 === 0 ? "color_white" : "color_sky");
  };
  for (let z = -18; z <= 20; z++) parapet(z);
  for (const s of [-1, 1]) {
    // from high on the tower down to the lowest point near the end, and a little up again to the small tower
    const level = (k: number): number => Math.round(k <= 5 ? 3 + 11 * ((5 - k) / 5) ** 1.5 : 3 + (k - 5) * 1.5);
    for (let k = 0; k <= 6; k++) {
      const z = s * (12 + k);
      const y = level(k);
      const before = k ? level(k - 1) : y;
      for (const x of [-3, 3]) {
        for (let h = Math.min(y, before); h <= Math.max(y, before); h++) d.put(x, h, z, "color_blue");
        if (k % 2) for (let h = 2; h < Math.min(y, before); h++) d.fill(x, h, z, "column_white");
      }
    }
  }
  for (const e of ENDS)
    for (const s of [-1, 1]) {
      for (let y = 1; y <= 7; y++) for (const x of [3, 4]) for (const z of [0, Math.sign(e)]) d.put(s * x, y, e + z, y === 7 ? "limestone" : "stone_bricks");
      for (const z of [0, Math.sign(e)]) (d.put(s * 3, 8, e + z, "spire_slate"), d.put(s * 4, 8, e + z, "spire_slate"));
    }

  // the land: the strip under the road and the parapets, the piers, and a small green on the city's side
  const stone = (x: number, z: number): boolean => z > -19 && z < SHORE && (Math.abs(x) <= 3 || TOWERS.some((c) => Math.abs(z - c) <= 4 && Math.abs(x) + Math.max(0, Math.abs(z - c) - 1) <= 9));
  const green = (x: number, z: number): boolean => z <= -17 && z >= -29 && x >= -8 && x <= 8 && Math.hypot(Math.max(0, x - 2) / 6.4, (z + 23) / 6.6) <= 1 && (x > -7 || (z >= -25 && z <= -21));
  plant(d, [[-5, -28], [0, -28], [-4, -18], [7, -23], [5, -27]], "oak_tree");
  plant(d, [[-6, -27], [4, -21], [-6, -19]], "street_lamp");
  plant(d, [[4, -23], [4, -25]], "bench", 1);
  plant(d, [[-3, -27], [5, -21], [-3, -19]], "flowers_red");
  const there = new Set(THERE.map(([x, z]) => `${x},${z}`));
  const used = new Set(d.blocks().map((b) => `${b.x},${b.z}`));
  const land: CommunityLand[] = columns(12, 30, (x, z) => used.has(`${x},${z}`) || stone(x, z) || green(x, z)).map(([x, z]) => {
    const type = stone(x, z) || (z > 0 && z < SHORE) ? "rocky_ground" : (x * 7 + z * 13) % 6 === 0 ? "meadow" : "grass";
    return there.has(`${x},${z}`) ? { x, z, type: "meadow", there: true } : { x, z, type };
  });
  return { blocks: d.blocks(), island: land.sort((a, b) => a.z - b.z || a.x - b.x) };
}
