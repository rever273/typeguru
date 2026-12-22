/**
 * D215: a Japanese castle keep: a sloping stone base, four white storeys each under its own dark tiled roof with turned-up corners, golden
 * fish on the ridge, rooms with stairs inside, a gate and cherry trees round it.
 */
import { coast, columns, Drawing, island, plant, riseRot, type CommunityDesign } from "./draw.js";

export function castleKeep(): CommunityDesign {
  const d = new Drawing();
  const box = (hx: number, hz: number): Array<[number, number]> => columns(hx, hz, () => true);
  // the stone base leans in; its top is a floor
  d.outline(box(10, 9), 1, "stone_masonry");
  d.outline(box(10, 9), 2, "stone_masonry");
  d.outline(box(9, 8), 3, "stone_masonry");
  d.outline(box(9, 8), 4, "stone_masonry");
  for (let x = -9; x <= 9; x++) for (let z = -8; z <= 8; z++) if (Math.abs(x) >= 6 || Math.abs(z) >= 5) d.put(x, 4, z, "stone_masonry");
  for (let x = -6; x <= 6; x++) for (let z = -5; z <= 5; z++) d.fill(x, 4, z, "oak_planks");
  // the gate passage and the stairs up to the door
  for (const x of [-1, 0, 1]) {
    for (let y = 1; y <= 4; y++) for (let z = 7; z <= 9; z++) d.del(x, y, z);
    for (let k = 0; k < 4; k++) {
      const z = 10 - k;
      for (let y = 1; y <= k; y++) d.put(x, y, z, "stone_masonry");
      d.put(x, 1 + k, z, "stairs_stone", riseRot(0, -1));
    }
  }

  /** a storey: white walls three blocks high with a dark corner post at each corner and windows */
  const storey = (y: number, hx: number, hz: number): void => {
    for (let h = y; h < y + 3; h++) d.outline(box(hx, hz), h, "plaster_white");
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (let h = y; h < y + 3; h++) d.put(sx * hx, h, sz * hz, "dark_log");
    for (let x = -hx + 2; x <= hx - 2; x += 2) for (const s of [-1, 1]) d.put(x, y + 1, s * hz, "window_wood");
    for (let z = -hz + 2; z <= hz - 2; z += 2) for (const s of [-1, 1]) d.put(s * hx, y + 1, z, "window_wood", 1);
  };
  /** a roof: an eave of tiles round the storey with turned-up corners and a low course on it; its middle is the next floor */
  const roof = (y: number, hx: number, hz: number, out: number): void => {
    for (let x = -hx - out; x <= hx + out; x++) for (let z = -hz - out; z <= hz + out; z++) d.put(x, y, z, Math.abs(x) < hx && Math.abs(z) < hz ? "oak_planks" : "slate_tiles");
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) d.put(sx * (hx + out), y + 1, sz * (hz + out), "slate_tiles");
  };
  storey(5, 7, 6);
  roof(8, 7, 6, 2);
  storey(9, 5, 4);
  roof(12, 5, 4, 2);
  storey(13, 4, 3);
  roof(16, 4, 3, 1);
  storey(17, 3, 2);
  // the top roof: a hip that closes into a ridge, a gable to the front, golden fish at its ends
  for (let x = -5; x <= 5; x++) for (let z = -4; z <= 4; z++) d.put(x, 20, z, "slate_tiles");
  for (let k = 0; k < 4; k++) for (const [x, z] of box(4 - (k > 1 ? k - 1 : 0), 3 - k)) d.put(x, 21 + k, z, "slate_tiles");
  for (let x = -2; x <= 2; x++) for (let y = 21; y <= 23; y++) if (Math.abs(x) <= 23 - y) d.put(x, y, 3, "plaster_white");
  for (const s of [-1, 1]) {
    d.put(s * 2, 25, 0, "color_yellow");
  }
  d.fill(0, 25, 0, "slate_tiles");
  // gables over the door and on the sides of the first roof
  for (const s of [-1, 1]) {
    for (let x = -3; x <= 3; x++) for (let y = 9; y <= 12; y++) if (Math.abs(x) <= 12 - y) d.put(x, y, s * 7, Math.abs(x) === 12 - y ? "slate_tiles" : "plaster_white");
    d.put(0, 10, s * 7, "color_yellow");
  }
  // the doors and the inner stairs
  d.put(0, 5, 6, "door_wood");
  d.put(0, 6, 6, "arch_stone");
  d.put(-1, 5, 6, "color_black");
  d.put(1, 5, 6, "color_black");
  const stair = (y: number, x0: number, z: number, dir: 1 | -1): void => {
    for (let k = 0; k < 3; k++) {
      const x = x0 + dir * k;
      for (let h = y; h < y + k; h++) d.put(x, h, z, "oak_planks");
      d.put(x, y + k, z, "stairs_wood", riseRot(dir, 0));
    }
    for (let k = 1; k < 3; k++) d.del(x0 + dir * k, y + 3, z);
  };
  stair(5, -4, -5, 1);
  stair(9, 3, -3, -1);
  stair(13, -2, -2, 1);
  // the rooms
  d.put(0, 5, -3, "armchair", riseRot(0, -1));
  d.put(-3, 5, 0, "dining_table");
  d.put(-4, 5, 0, "chair", riseRot(-1, 0));
  d.put(3, 5, 1, "wardrobe", 1);
  d.put(5, 5, -3, "wooden_crate");
  d.put(5, 5, 4, "floor_lamp");
  d.put(-5, 5, 4, "houseplant");
  d.put(0, 9, 0, "dining_table");
  d.put(1, 9, 0, "chair", riseRot(1, 0));
  d.put(-3, 9, 2, "bed", 0);
  d.put(3, 9, 2, "floor_lamp");
  d.put(0, 13, 0, "armchair", riseRot(0, -1));
  d.put(2, 13, 2, "floor_lamp");
  d.put(0, 17, 0, "dining_table");

  // the outer yard: a white wall with tiles on the back and sides, a gate in front, cherry trees and lanterns
  for (let x = -13; x <= 13; x++) for (const z of [-13, 13]) if (z < 0 || Math.abs(x) > 2) d.put(x, 1, z, "plaster_white");
  for (let z = -12; z <= 12; z++) for (const x of [-13, 13]) d.put(x, 1, z, "plaster_white");
  for (const x of [-3, 3]) for (let y = 1; y <= 4; y++) d.put(x, y, 13, "dark_log");
  for (let x = -4; x <= 4; x++) d.put(x, 5, 13, "slate_tiles");
  for (const x of [-4, 4]) d.put(x, 6, 13, "slate_tiles");
  for (const x of [-2, -1, 0, 1, 2]) for (const z of [11, 12, 13]) d.fill(x, 1, z, "gravel_path");
  plant(d, [[-11, 11], [11, 11], [-11, -11], [11, -11], [-12, 4], [12, 4], [-12, -3], [12, -3], [-7, 11], [7, 11]], "cherry_tree");
  plant(d, [[-5, 11], [5, 11], [-11, 8], [11, 8]], "garden_lantern");
  plant(d, [[-6, -11], [0, -11], [6, -11]], "pine_tree");
  const land = island(d, 14, 14, coast(14, 14, 0.4));
  return { blocks: d.blocks(), island: land };
}
