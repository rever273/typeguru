/**
 * D215: a round temple hall on three marble terraces (after the Hall of Prayer for Good Harvests): red walls with doors to the four sides,
 * three deep blue roofs one above the other with golden rims, and a gilded finial. Gardens of cypresses round it.
 */
import { coast, columns, Drawing, island, isEdge, plant, riseRot, type CommunityDesign } from "./draw.js";

export function heavenHall(): CommunityDesign {
  const d = new Drawing();
  const round = (r: number): Array<[number, number]> => columns(Math.ceil(r), Math.ceil(r), (x, z) => Math.hypot(x, z) <= r);
  const sides = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
  // the terraces, each a ring under the edge of the one above, the top one a full floor
  d.disc(0, 0, 1, 12.3, "marble", 9.6);
  d.disc(0, 0, 2, 9.9, "marble", 7);
  d.disc(0, 0, 3, 7.4, "limestone");
  // white balustrades round each terrace, open where the stairs climb
  for (const [r, y] of [[12.3, 2], [9.9, 3], [7.4, 4]] as const) {
    const ring = round(r);
    const set = new Set(ring.map(([x, z]) => `${x},${z}`));
    for (const [x, z] of ring) {
      if (!isEdge(set, x, z) || Math.min(Math.abs(x), Math.abs(z)) <= 1 || (x + z) % 2 !== 0) continue;
      d.put(x, y, z, "column_white");
    }
  }
  // the stairs up the four sides: each step a block higher and nearer
  for (const [sx, sz] of sides) {
    for (let w = -1; w <= 1; w++) {
      const cell = (k: number): [number, number] => [sx * k + (sz ? w : 0), sz * k + (sx ? w : 0)];
      const step = (k: number, y: number): void => {
        const [x, z] = cell(k);
        for (let below = 1; below < y; below++) d.put(x, below, z, "marble");
        d.put(x, y, z, "stairs_stone", riseRot(-sx, -sz));
      };
      step(13, 1);
      step(10, 2);
      step(8, 3);
    }
  }
  // the hall: red walls and columns, doors to the four sides, lattice windows
  const hall = round(5.3);
  for (let y = 4; y <= 9; y++) d.outline(hall, y, y === 9 ? "color_green" : "color_red");
  const ringOf = (cells: Array<[number, number]>) => {
    const set = new Set(cells.map(([x, z]) => `${x},${z}`));
    return cells.filter(([x, z]) => isEdge(set, x, z));
  };
  for (const [x, z] of ringOf(hall)) {
    const angle = Math.round((Math.atan2(z, x) / Math.PI) * 12);
    if (angle % 2 !== 0) for (let y = 5; y <= 7; y++) d.put(x, y, z, "window_wood", Math.abs(x) > Math.abs(z) ? 1 : 0);
    else for (let y = 4; y <= 8; y++) d.put(x, y, z, "barn_red_wood");
  }
  for (const [sx, sz] of sides) {
    for (const w of [-1, 0, 1]) {
      const x = sx * 5 + (sz ? w : 0);
      const z = sz * 5 + (sx ? w : 0);
      d.put(x, 4, z, "door_red", sx ? 1 : 0);
      d.put(x, 5, z, "arch_stone", sx ? 1 : 0);
      d.put(x, 6, z, "color_yellow");
    }
  }
  // inside: four gilded pillars, the altar table, lamps and seats
  for (const [x, z] of [[-2, -2], [2, -2], [-2, 2], [2, 2]] as const) for (let y = 4; y <= 9; y++) d.put(x, y, z, "color_yellow");
  d.put(0, 4, -3, "armchair", riseRot(0, -1));
  d.put(0, 4, -1, "dining_table");
  d.put(-3, 4, 0, "floor_lamp");
  d.put(3, 4, 0, "floor_lamp");
  d.put(-3, 4, 2, "houseplant");
  d.put(3, 4, 2, "houseplant");

  /** a roof: a wide blue eave with a golden rim, then a narrower course on it */
  const roof = (y: number, r: number, inner: number): void => {
    d.disc(0, 0, y, r, "color_navy", inner);
    const set = new Set(round(r).map(([x, z]) => `${x},${z}`));
    for (const [x, z] of round(r)) if (isEdge(set, x, z)) d.put(x, y, z, "color_yellow");
    d.disc(0, 0, y + 1, r - 1.4, "color_blue", inner - 1.2);
    d.disc(0, 0, y + 2, r - 2.8, "color_blue", inner - 2.4);
  };
  const drum = (y: number, top: number, r: number): void => {
    for (let h = y; h <= top; h++) d.outline(round(r), h, h === top ? "color_green" : "color_red");
    const set = new Set(round(r).map(([x, z]) => `${x},${z}`));
    for (const [x, z] of round(r)) if (isEdge(set, x, z) && (x + z) % 2 === 0) d.put(x, y + 1, z, "window_wood", Math.abs(x) > Math.abs(z) ? 1 : 0);
  };
  roof(10, 7.8, 4.4);
  drum(13, 15, 4.4);
  roof(16, 6.6, 3.4);
  drum(19, 21, 3.4);
  d.disc(0, 0, 22, 5.6, "color_navy", 2.2);
  for (const [x, z] of ringOf(round(5.6))) d.put(x, 22, z, "color_yellow");
  d.disc(0, 0, 23, 4.5, "color_blue", 1.6);
  d.disc(0, 0, 24, 3.6, "color_blue", 1);
  d.disc(0, 0, 25, 2.8, "color_blue");
  d.disc(0, 0, 26, 2, "color_blue");
  d.disc(0, 0, 27, 1.1, "color_yellow");
  d.put(0, 28, 0, "color_yellow");
  d.put(0, 29, 0, "color_yellow");
  d.put(0, 30, 0, "spire_slate");

  // the gardens: cypresses in rows, lanterns by the stairs
  plant(d, [[-13, -10], [-10, -13], [10, -13], [13, -10], [-13, 10], [13, 10], [-10, 13], [10, 13], [-14, -5], [14, -5], [-14, 5], [14, 5]], "pine_tree");
  plant(d, [[-2, 14], [2, 14], [14, -2], [14, 2], [-14, -2], [-14, 2], [-2, -14], [2, -14]], "garden_lantern");
  plant(d, [[-8, 12], [8, 12], [12, 8], [12, -8]], "flower_bed");
  const land = island(d, 15, 15, coast(15, 15, 2.2));
  return { blocks: d.blocks(), island: land };
}
