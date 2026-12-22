/**
 * D215: a tall ship on a slipway: a dark wooden hull with a yellow gun deck, three masts with square sails, a stern castle with the captain's
 * cabin, a forecastle, and a hold with barrels and crates, on a sandy shipyard shore. Bow to +x.
 */
import { coast, columns, Drawing, island, isEdge, plant, riseRot, type CommunityDesign } from "./draw.js";

export function galleon(): CommunityDesign {
  const d = new Drawing();
  // the half beam of the deck along the ship
  const beam = (x: number): number => (x < -12 ? 4 : x <= 6 ? 5 : Math.round(5 * (1 - ((x - 6) / 10) ** 1.8)));
  // the hull is narrower at the keel and leans out to the deck
  const half = (x: number, y: number): number => beam(x) - (y === 1 ? 2 : y === 2 ? 1 : 0);
  const at = (y: number): Array<[number, number]> => columns(16, 7, (x, z) => x >= (y === 1 ? -13 : -15) && x <= (y === 1 ? 12 : 14) && half(x, y) >= 0 && Math.abs(z) <= half(x, y));
  for (const [x, z] of at(1)) d.put(x, 1, z, "dark_planks");
  for (let y = 2; y <= 5; y++) d.outline(at(y), y, y === 4 ? "color_yellow" : y === 5 ? "barn_red_wood" : "dark_planks");
  // gun ports along the yellow band
  for (let x = -12; x <= 9; x += 3) for (const s of [-1, 1]) d.put(x, 4, s * half(x, 4), "color_black");
  for (const [x, z] of at(6)) d.put(x, 6, z, "oak_planks");
  // bulwarks of the main deck
  d.outline(at(6), 7, "dark_planks");
  // the stern castle: the captain's cabin and the poop deck above it
  const stern = columns(16, 7, (x, z) => x >= -15 && x <= -8 && Math.abs(z) <= beam(x));
  for (let y = 7; y <= 9; y++) d.outline(stern, y, y === 9 ? "barn_red_wood" : "dark_planks");
  for (const [x, z] of stern) d.put(x, 10, z, "oak_planks");
  d.outline(stern, 11, "dark_planks");
  for (const z of [-3, -1, 1, 3]) d.put(-15, 8, z, "window_wood", 1);
  for (const x of [-13, -11, -9]) for (const s of [-1, 1]) d.put(x, 8, s * beam(x), "window_wood");
  d.put(-8, 7, 0, "door_wood", 1);
  d.put(-8, 8, 0, "arch_stone", 1);
  // the cabin: a table with charts, chairs, a bed, a chest of drawers and a lamp
  d.put(-12, 7, 0, "dining_table");
  d.put(-13, 7, 0, "armchair", riseRot(1, 0));
  d.put(-11, 7, 0, "chair", riseRot(-1, 0));
  d.put(-13, 7, -3, "bed", 1);
  d.put(-13, 7, 3, "wardrobe", 1);
  d.put(-10, 7, 3, "floor_lamp");
  d.put(-10, 7, -3, "wooden_crate");
  // the forecastle
  const fore = columns(16, 7, (x, z) => x >= 8 && x <= 14 && beam(x) >= 0 && Math.abs(z) <= beam(x));
  d.outline(fore, 7, "dark_planks");
  for (const [x, z] of fore) d.put(x, 8, z, "oak_planks");
  d.outline(fore, 9, "dark_planks");
  d.put(8, 7, 0, "door_wood", 1);
  // the hold: cargo, and a ladder up through the deck
  for (const [x, z] of [[-9, -2], [-9, 2], [-6, -3], [-6, 3], [2, -3], [3, -3], [2, 3], [7, 0], [-12, 1], [-12, -1]] as const) d.put(x, 2, z, (x + z) % 2 ? "wooden_crate" : "color_brown");
  for (let k = 0; k < 5; k++) {
    const x = -3 + k;
    for (let y = 2; y < 2 + k; y++) d.put(x, y, 0, "oak_planks");
    d.put(x, 2 + k, 0, "stairs_wood", riseRot(1, 0));
  }
  for (const x of [-2, -1, 0]) d.del(x, 6, 0);
  // cargo and coils on deck, a capstan
  for (const [x, z, t] of [[5, 3, "color_brown"], [6, -3, "wooden_crate"], [-6, 3, "wooden_crate"], [-7, 3, "color_brown"], [5, -3, "wooden_crate"]] as const) d.put(x, 7, z, t);
  d.put(6, 7, 0, "oak_log");

  // the masts, their yards and square sails; a red cross on the mainsail
  const mast = (x: number, from: number, top: number, sails: ReadonlyArray<readonly [number, number, number]>, cross: boolean): void => {
    for (let y = from; y <= top; y++) d.put(x, y, 0, "dark_log");
    sails.forEach(([low, high, w], i) => {
      for (let y = low; y <= high; y++)
        for (let z = -w; z <= w; z++) {
          const red = cross && i === 0 && (Math.abs(z) <= 0 || y === low + 3);
          d.put(x + 1, y, z, red ? "color_red" : "color_white");
        }
      for (let z = -w - 1; z <= w + 1; z++) d.put(x + 1, high + 1, z, "dark_log");
    });
  };
  mast(0, 2, 27, [[9, 15, 6], [18, 22, 4]], true);
  mast(8, 9, 23, [[11, 15, 4], [18, 20, 3]], false);
  mast(-10, 11, 22, [[13, 17, 3]], false);
  // the crow's nest and the flags
  d.disc(0, 0, 24, 1.5, "oak_planks");
  d.put(0, 24, 0, "dark_log");
  d.outline(columns(1, 1, () => true), 25, "dark_planks");
  for (const [x, top] of [[0, 28], [8, 24], [-10, 23]] as const) {
    d.put(x, top, 0, "color_red");
    d.put(x - 1, top, 0, "color_red");
  }
  // the bowsprit climbs from the bow, the stern carries two lanterns
  for (const [x, y] of [[15, 6], [15, 7], [16, 7], [16, 8], [17, 8], [17, 9], [18, 9]] as const) d.put(x, y, 0, "dark_log");
  d.put(14, 6, 0, "dark_log");
  for (const s of [-1, 1]) d.put(-15, 12, s * 3, "torch");

  // the slipway: shores leaning on the hull, the anchor, timber and the yard's tools
  for (let x = -10; x <= 8; x += 6)
    for (const s of [-1, 1]) {
      d.put(x, 1, s * (beam(x) - 1), "oak_log");
      d.put(x, 1, s * beam(x), "oak_log");
      d.put(x, 1, s * (beam(x) + 1), "oak_log");
      d.put(x, 2, s * beam(x), "oak_log");
    }
  for (let x = -14; x <= -9; x++) {
    d.put(x, 1, 7, "oak_log", 1);
    if (x % 2) d.put(x, 2, 7, "oak_log", 1);
  }
  plant(d, [[14, 4], [15, 4]], "wooden_crate");
  plant(d, [[13, -5], [12, -6], [-17, 5]], "barrel");
  plant(d, [[17, 3]], "anchor");
  plant(d, [[-17, -6], [16, -6], [-4, 8], [6, -8]], "street_lamp");
  plant(d, [[-18, -2], [-18, 3], [18, -3]], "palm_tree");
  plant(d, [[3, 8], [-7, -8]], "bench");

  const land = island(d, 19, 9, coast(19, 9, 1.3), (x, z) => (Math.abs(z) <= 6 && x > -17 && x < 17 ? "gravel" : (x * 5 + z * 3) % 7 === 0 ? "meadow" : "sand"));
  return { blocks: d.blocks(), island: land };
}
