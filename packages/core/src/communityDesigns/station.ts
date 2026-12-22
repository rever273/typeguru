/**
 * D215: a Victorian railway terminus: a long brick hall under a glass barrel roof with iron ribs, a clock tower, a platform with a canopy and
 * a steam train with two carriages beside it.
 */
import { coast, columns, Drawing, island, plant, riseRot, type CommunityDesign } from "./draw.js";

export function station(): CommunityDesign {
  const d = new Drawing();
  // the hall: brick walls with tall arched windows and stone piers
  const hall = columns(16, 8, (x, z) => x >= -14 && x <= 10 && z >= -8 && z <= 2);
  for (let y = 1; y <= 6; y++) d.outline(hall, y, y === 1 ? "stone_bricks" : y === 6 ? "limestone" : "red_brick");
  for (let x = -12; x <= 8; x += 4)
    for (const z of [-8, 2]) {
      for (let y = 2; y <= 3; y++) (d.put(x, y, z, "window_white"), d.put(x + 1, y, z, "window_white"));
      d.put(x, 4, z, "arch_brick");
      d.put(x + 1, 4, z, "arch_brick");
      for (let y = 1; y <= 6; y++) d.put(x - 1, y, z, "limestone");
    }
  for (const x of [-4, -3, 0, 1]) {
    d.put(x, 1, 2, "door_wood");
    d.put(x, 2, 2, "arch_stone");
  }
  // the barrel roof along the hall: glass with dark iron ribs; the ends are glazed screens with a fan of glass
  const top = (z: number): number => 6 + Math.max(1, Math.round(6 * Math.sqrt(Math.max(0, 1 - ((z + 3) / 6) ** 2))));
  for (let x = -14; x <= 10; x++)
    for (let z = -8; z <= 2; z++) {
      const h = top(z);
      // the skin is stepped: fill down to the neighbour's height so it has no gaps
      const low = Math.max(7, Math.min(h, (z <= -3 ? top(z - 1) : top(z + 1)) + 1));
      const rib = (x + 14) % 4 === 0;
      for (let y = z === -8 || z === 2 ? 7 : low; y <= h; y++) d.put(x, y, z, rib ? "dark_concrete" : "glass_block");
      if (x === -14 || x === 10) for (let y = 7; y <= h; y++) d.put(x, y, z, y === h || (z + 3) % 2 === 0 ? "dark_concrete" : "window_wood", 1);
    }
  // inside: benches, a ticket office with its counter, lamps and luggage
  for (let x = -9; x <= 5; x += 5) {
    d.put(x, 1, -3, "bench");
    d.put(x + 1, 1, -3, "bench", 2);
  }
  for (const x of [-12, -11, -10]) d.put(x, 1, -5, "oak_planks");
  d.put(-12, 1, -6, "chair", 2);
  d.put(-10, 1, -7, "wardrobe", 0);
  for (const [x, z] of [[7, -6], [8, -6], [8, -5]] as const) d.put(x, 1, z, "wooden_crate");
  for (const x of [-7, 0, 6]) d.put(x, 1, -6, "floor_lamp");

  // the clock tower at the east end
  const tower = columns(20, 8, (x, z) => x >= 11 && x <= 15 && z >= -2 && z <= 2);
  for (let y = 1; y <= 21; y++) d.outline(tower, y, y === 1 || y === 7 || y === 14 || y === 21 ? "limestone" : "red_brick");
  for (const y of [3, 10]) for (const [x, z] of [[13, 2], [13, -2], [15, 0]] as const) (d.put(x, y, z, "window_white", x === 15 ? 1 : 0), d.put(x, y + 1, z, "window_white", x === 15 ? 1 : 0));
  d.put(13, 1, 2, "door_red");
  d.put(13, 2, 2, "arch_stone");
  // four clock faces: white dials with black hands
  for (let y = 16; y <= 19; y++)
    for (let k = -1; k <= 1; k++) {
      const ink = (y === 17 && k >= 0) || (k === 0 && y === 18);
      const t = ink ? "color_black" : "color_white";
      d.put(13 + k, y, 2, t);
      d.put(13 - k, y, -2, t);
      d.put(15, y, -k, t);
      d.put(11, y, k, t);
    }
  for (const [x, z] of tower) d.put(x, 22, z, "slate_tiles");
  d.outline(tower, 23, "stone_bricks");
  for (const [x, z] of columns(20, 8, (x, z) => x >= 12 && x <= 14 && Math.abs(z) <= 1)) (d.put(x, 23, z, "slate_tiles"), d.put(x, 24, z, "slate_tiles"));
  d.put(13, 25, 0, "slate_tiles");
  d.put(13, 26, 0, "verdigris");
  d.put(13, 27, 0, "spire_slate");
  for (const sx of [11, 15]) for (const sz of [-2, 2]) (d.put(sx, 24, sz, "column_stone"), d.put(sx, 25, sz, "torch"));

  // the platform with its canopy on iron posts
  for (let x = -16; x <= 14; x++) for (const z of [3, 4, 5]) d.fill(x, 1, z, "polished_stone");
  for (let x = -15; x <= 13; x += 4) for (let y = 2; y <= 4; y++) d.put(x, y, 4, "dark_log");
  for (let x = -16; x <= 14; x++) for (const z of [3, 4, 5]) d.put(x, 5, z, z === 4 ? "dark_planks" : "verdigris");
  for (const x of [-13, -5, 3, 11]) (d.put(x, 2, 5, "sofa", 2), d.put(x + 2, 2, 3, "wooden_crate"));

  // the train: a locomotive with a boiler, stack and cab, and two carriages
  const wheels = (x0: number, x1: number): void => {
    for (let x = x0; x <= x1; x++) for (const z of [7, 8, 9]) d.put(x, 1, z, z === 8 ? "dark_concrete" : (x - x0) % 3 === 2 ? "iron_block" : "color_black");
  };
  wheels(5, 14);
  for (let x = 8; x <= 13; x++) for (const z of [7, 8, 9]) for (const y of [2, 3]) d.put(x, y, z, x === 10 || x === 13 ? "copper" : "color_black");
  for (let x = 8; x <= 13; x++) d.put(x, 4, 8, "color_black");
  d.put(14, 2, 8, "color_red");
  d.put(14, 1, 7, "color_red");
  d.put(14, 1, 9, "color_red");
  d.put(14, 3, 8, "torch");
  d.put(12, 5, 8, "color_black");
  d.put(12, 6, 8, "chimney_dark");
  d.put(10, 5, 8, "copper");
  for (let x = 5; x <= 7; x++) for (const z of [7, 8, 9]) (d.put(x, 2, z, "barn_red_wood"), d.put(x, 3, z, x === 6 && z !== 8 ? "window_wood" : "barn_red_wood"), d.put(x, 4, z, x === 6 && z !== 8 ? "window_wood" : "barn_red_wood"), d.put(x, 5, z, "color_black"));
  for (const x0 of [-15, -5]) {
    wheels(x0, x0 + 8);
    d.put(x0 + 9, 1, 8, "iron_block");
    for (let x = x0; x <= x0 + 8; x++)
      for (const z of [7, 8, 9]) {
        d.put(x, 2, z, "color_green");
        if (z !== 8 || x === x0 || x === x0 + 8) d.put(x, 3, z, (x - x0) % 2 ? "window_wood" : "color_green");
        d.put(x, 4, z, "color_yellow");
        d.put(x, 5, z, "metal_sheet");
      }
  }
  // the forecourt
  plant(d, [[-17, -10], [-9, -11], [-1, -11], [7, -11], [14, -9], [17, -4], [17, 5]], "oak_tree");
  plant(d, [[-13, -10], [-5, -10], [3, -10], [15, -5]], "street_lamp");
  plant(d, [[-18, 2], [-18, -3]], "flower_bed");
  const land = island(d, 19, 12, coast(19, 12, 5.2), (x, z) => (z >= 6 && z <= 10 ? "gravel" : z < -8 && z > -11 ? "rocky_ground" : "grass"));
  return { blocks: d.blocks(), island: land };
}
