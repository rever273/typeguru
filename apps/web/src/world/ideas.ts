import { blockType, isWallDecor } from "@typeguru/core";

/**
 * D155: ideas for building in TypeWorld: small voxel plans made of the catalog's blocks, shown as pictures (never placed in the world).
 * A plan stands on land: y = 1 is the first level above the ground, the land under it (its base) is not part of the plan. x grows to the
 * right, z towards the viewer (the front of a building faces +z). Roof and stairs turns follow the catalog: a roof with turn 0 rises
 * towards -z, 1 towards -x, 2 towards +z, 3 towards +x.
 */

export interface IdeaBlock {
  x: number;
  y: number;
  z: number;
  type: string;
  rot: number;
}

/** TG_013 stage 1: how much work a plan is (explicit; the simple ones are all well under the complex ones in blocks) */
export type IdeaEffort = "simple" | "complex";

export interface Idea {
  id: string;
  blocks: IdeaBlock[];
  effort: IdeaEffort;
  /** a plan that can be a person's home (the "My Home" tab lists these; later stages add the protected-plot flow) */
  home?: boolean;
}

class Plan {
  private readonly cells = new Map<string, IdeaBlock>();
  put(x: number, y: number, z: number, type: string, rot = 0): this {
    this.cells.set(`${x},${y},${z}${isWallDecor(type) ? `#${rot}` : ""}`, { x, y, z, type, rot });
    return this;
  }
  fill(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, type: string, rot = 0): this {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) this.put(x, y, z, type, rot);
    return this;
  }
  /** the outline of a rectangle on levels y0..y1 (without its corners when `cut`) */
  ring(x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, type: string | ((x: number, y: number, z: number) => string), cut = false): this {
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++)
        for (let z = z0; z <= z1; z++) {
          if (x !== x0 && x !== x1 && z !== z0 && z !== z1) continue;
          if (cut && (x === x0 || x === x1) && (z === z0 || z === z1)) continue;
          this.put(x, y, z, typeof type === "string" ? type : type(x, y, z));
        }
    return this;
  }
  /** roof pieces round a rectangle on level y, each rising towards the inside */
  eaves(x0: number, z0: number, x1: number, z1: number, y: number, type: string): this {
    for (let x = x0; x <= x1; x++) {
      this.put(x, y, z0, type, 2);
      this.put(x, y, z1, type, 0);
    }
    for (let z = z0 + 1; z < z1; z++) {
      this.put(x0, y, z, type, 3);
      this.put(x1, y, z, type, 1);
    }
    return this;
  }
  /** a gable roof over x0..x1 × z0..z1 from level y, its ridge along x; the gable ends at x = g0 and g1 are walls of `wall` */
  gableX(x0: number, z0: number, x1: number, z1: number, y: number, roof: string, ridge: string, wall: string, g0: number, g1: number): this {
    for (let k = 0; z0 + k <= z1 - k; k++) {
      const a = z0 + k;
      const b = z1 - k;
      for (let x = x0; x <= x1; x++) {
        if (a === b) this.put(x, y + k, a, ridge);
        else {
          this.put(x, y + k, a, roof, 2);
          this.put(x, y + k, b, roof, 0);
        }
      }
      for (let z = a + 1; z < b; z++) {
        this.put(g0, y + k, z, wall);
        this.put(g1, y + k, z, wall);
      }
    }
    return this;
  }
  /** the same with the ridge along z (the slopes face the sides) */
  gableZ(x0: number, z0: number, x1: number, z1: number, y: number, roof: string, ridge: string, wall: string, g0: number, g1: number): this {
    for (let k = 0; x0 + k <= x1 - k; k++) {
      const a = x0 + k;
      const b = x1 - k;
      for (let z = z0; z <= z1; z++) {
        if (a === b) this.put(a, y + k, z, ridge);
        else {
          this.put(a, y + k, z, roof, 3);
          this.put(b, y + k, z, roof, 1);
        }
      }
      for (let x = a + 1; x < b; x++) {
        this.put(x, y + k, g0, wall);
        this.put(x, y + k, g1, wall);
      }
    }
    return this;
  }
  blocks(): IdeaBlock[] {
    return [...this.cells.values()];
  }
}

const cottage = (): Plan => {
  const p = new Plan();
  p.ring(0, 0, 6, 4, 1, 3, (x, _y, z) => ((x === 0 || x === 6) && (z === 0 || z === 4) ? "oak_log" : "plaster_white"));
  p.put(3, 1, 4, "door_wood");
  for (const [x, z] of [[1, 4], [5, 4], [1, 0], [5, 0]] as Array<[number, number]>) p.put(x, 2, z, "window_wood");
  p.put(0, 2, 2, "window_wood").put(6, 2, 2, "window_wood");
  p.gableX(-1, -1, 7, 5, 4, "roof_red", "roof_tiles", "plaster_white", 0, 6);
  p.fill(5, 1, 1, 5, 8, 1, "red_brick");
  p.put(1, 1, 5, "flowers_red").put(5, 1, 5, "flowers_yellow");
  return p;
};

const shop = (): Plan => {
  const p = new Plan();
  p.ring(0, 0, 6, 4, 1, 3, "yellow_brick");
  p.fill(1, 1, 4, 5, 2, 4, "window_white");
  p.put(3, 1, 4, "door_red").put(3, 2, 4, "yellow_brick");
  p.fill(0, 4, 0, 6, 4, 4, "dark_brick");
  for (let x = 0; x <= 6; x++) p.put(x, 3, 5, x % 2 ? "awning_red" : "awning_green");
  p.put(-1, 2, 2, "shop_sign", 3);
  p.put(1, 1, 5, "planter_red").put(5, 1, 5, "planter_red");
  p.put(-1, 1, 5, "street_lamp");
  return p;
};

const modernHouse = (): Plan => {
  const p = new Plan();
  p.ring(0, 0, 8, 6, 1, 3, (x, _y, z) => (z === 6 && x > 0 && x < 8 ? "glass_block" : x === 0 ? "teak_planks" : "plaster_white"));
  p.put(2, 1, 6, "door_glass").fill(2, 2, 6, 2, 3, 6, "glass_block");
  p.fill(0, 4, 0, 8, 4, 6, "concrete");
  p.ring(3, 0, 8, 6, 5, 7, (x, _y, z) => (z === 6 && x > 3 && x < 8 ? "glass_block" : x === 8 && z > 0 && z < 6 ? "glass_block" : "concrete_panel"));
  p.fill(3, 8, 0, 8, 8, 6, "concrete");
  for (let z = 0; z <= 6; z++) p.put(0, 5, z, "fence_iron", 1);
  for (let x = 1; x <= 2; x++) p.put(x, 5, 6, "fence_iron");
  p.put(-1, 1, 6, "bush").put(9, 1, 6, "palm_tree");
  return p;
};

const skyscraper = (): Plan => {
  const p = new Plan();
  const corner = (x: number, z: number) => (x === 0 || x === 6) && (z === 0 || z === 6);
  p.ring(0, 0, 6, 6, 1, 3, (x, _y, z) => (corner(x, z) ? "dark_concrete" : "glass_block"));
  p.put(3, 1, 6, "door_glass");
  p.ring(0, 0, 6, 6, 4, 22, (x, y, z) => (corner(x, z) || y % 4 === 0 ? "dark_concrete" : "glass_block"));
  p.fill(0, 23, 0, 6, 23, 6, "dark_concrete");
  p.put(3, 24, 3, "antenna");
  p.put(1, 24, 1, "solar_panel").put(5, 24, 5, "solar_panel");
  return p;
};

const castleTower = (): Plan => {
  const p = new Plan();
  p.ring(0, 0, 6, 6, 1, 9, (_x, y) => (y <= 2 ? "castle_wall_mossy" : "castle_wall"));
  p.put(3, 1, 6, "arch_stone");
  for (const y of [4, 7]) p.put(3, y, 6, "window_shutters").put(0, y, 3, "window_shutters").put(6, y, 3, "window_shutters");
  p.fill(0, 10, 0, 6, 10, 6, "castle_wall");
  p.ring(0, 0, 6, 6, 11, 11, (x, _y, z) => ((x + z) % 2 === 0 ? "battlement" : ""));
  p.ring(2, 2, 4, 4, 11, 13, "castle_wall_dark");
  p.fill(2, 14, 2, 4, 14, 4, "castle_wall_dark");
  p.put(3, 15, 3, "spire_red");
  p.put(1, 5, 7, "banner_red").put(5, 5, 7, "banner_red");
  p.put(2, 1, 7, "torch").put(4, 1, 7, "torch");
  return p;
};

const lighthouse = (): Plan => {
  const p = new Plan();
  p.fill(0, 1, 0, 6, 1, 6, "stone");
  p.ring(1, 1, 5, 5, 2, 11, (_x, y) => (Math.floor((y - 2) / 2) % 2 ? "color_white" : "color_red"), true);
  p.put(3, 2, 5, "door_wood");
  p.fill(0, 12, 0, 6, 12, 6, "polished_stone");
  for (let k = 1; k <= 5; k++) p.put(k, 13, 0, "fence_iron").put(k, 13, 6, "fence_iron").put(0, 13, k, "fence_iron", 1).put(6, 13, k, "fence_iron", 1);
  p.ring(2, 2, 4, 4, 13, 14, "glass_block");
  p.fill(2, 15, 2, 4, 15, 4, "metal_sheet");
  p.put(3, 16, 3, "dome_gold");
  p.put(-1, 1, 5, "boulder").put(7, 1, 1, "boulder");
  return p;
};

const windmill = (): Plan => {
  const p = new Plan();
  p.ring(0, 0, 4, 4, 1, 5, "cobblestone");
  p.put(2, 1, 4, "door_wood");
  p.put(2, 3, 4, "window_wood").put(0, 3, 2, "window_wood");
  p.fill(0, 6, 0, 4, 6, 4, "cobblestone");
  p.ring(1, 1, 3, 3, 7, 8, "white_wood");
  p.eaves(1, 1, 3, 3, 9, "roof_thatch").put(2, 9, 2, "oak_planks");
  p.put(2, 10, 2, "roof_thatch");
  p.put(2, 8, 4, "dark_planks").put(2, 8, 5, "dark_planks");
  for (let k = 1; k <= 3; k++) {
    p.put(2, 8 + k, 5, "white_wood").put(2, 8 - k, 5, "white_wood");
    p.put(2 - k, 8, 5, "white_wood").put(2 + k, 8, 5, "white_wood");
  }
  p.put(-2, 1, 1, "bush").put(6, 1, 0, "bush");
  return p;
};

const pagoda = (): Plan => {
  const p = new Plan();
  p.fill(0, 1, 0, 10, 1, 10, "stone_bricks");
  const body = (a: number, b: number, y0: number, y1: number) =>
    p.ring(a, a, b, b, y0, y1, (x, _y, z) => ((x === a || x === b) && (z === a || z === b) ? "color_red" : (x + z) % 2 ? "dark_planks" : "color_red"));
  body(2, 8, 2, 4);
  p.put(5, 2, 8, "door_red");
  p.eaves(1, 1, 9, 9, 5, "roof_slate").fill(2, 5, 2, 8, 5, 8, "dark_planks");
  body(3, 7, 6, 7);
  p.eaves(2, 2, 8, 8, 8, "roof_slate").fill(3, 8, 3, 7, 8, 7, "dark_planks");
  body(4, 6, 9, 10);
  p.eaves(3, 3, 7, 7, 11, "roof_slate").fill(4, 11, 4, 6, 11, 6, "dark_planks");
  p.eaves(4, 4, 6, 6, 12, "roof_slate").put(5, 12, 5, "dark_planks");
  p.put(5, 13, 5, "spire_red");
  p.put(1, 2, 10, "torch").put(9, 2, 10, "torch");
  p.put(-1, 1, 1, "cherry_tree").put(11, 1, 9, "cherry_tree");
  return p;
};

const temple = (): Plan => {
  const p = new Plan();
  p.fill(0, 1, 0, 10, 1, 14, "marble");
  p.fill(1, 2, 1, 9, 2, 13, "marble");
  for (let x = 1; x <= 9; x += 2) for (const z of [1, 13]) p.fill(x, 3, z, x, 6, z, "column_white");
  for (let z = 3; z <= 11; z += 2) for (const x of [1, 9]) p.fill(x, 3, z, x, 6, z, "column_white");
  p.ring(3, 4, 7, 10, 3, 6, "white_brick");
  p.put(5, 3, 10, "door_wood");
  p.ring(1, 1, 9, 13, 7, 7, "marble");
  p.gableZ(1, 1, 9, 13, 8, "roof_slate", "marble", "marble", 1, 13);
  return p;
};

const pyramid = (): Plan => {
  const p = new Plan();
  for (let k = 0; k <= 5; k++) p.fill(k, 1 + k, k, 12 - k, 1 + k, 12 - k, "sandstone");
  for (let k = 0; k <= 5; k++) p.put(6, 1 + k, 12 - k, "stairs_sandstone");
  p.put(6, 7, 6, "pyramid_gold");
  p.put(-1, 1, 13, "obelisk").put(13, 1, 13, "obelisk");
  p.put(-2, 1, 4, "palm_tree").put(14, 1, 2, "palm_tree");
  return p;
};

const fountain = (): Plan => {
  const p = new Plan();
  p.fill(1, 1, 1, 7, 1, 7, "color_sky");
  p.ring(0, 0, 8, 8, 1, 1, "stone_bricks", true);
  p.fill(4, 2, 4, 4, 3, 4, "column_white");
  p.ring(3, 3, 5, 5, 4, 4, "stone_bricks").put(4, 4, 4, "color_sky");
  p.put(4, 5, 4, "column_white").put(4, 6, 4, "crystal_blue");
  for (const [x, z] of [[0, 0], [8, 0], [0, 8], [8, 8]] as Array<[number, number]>) p.put(x, 1, z, x === z ? "flowers_red" : "flowers_yellow");
  for (const [x, z, r] of [[4, -1, 0], [4, 9, 2], [-1, 4, 3], [9, 4, 1]] as Array<[number, number, number]>) p.put(x, 1, z, "bench", r);
  return p;
};

const park = (): Plan => {
  const p = new Plan();
  p.fill(0, 1, 5, 12, 1, 5, "garden_path").fill(6, 1, 0, 6, 1, 10, "garden_path");
  p.fill(1, 1, 1, 3, 1, 3, "color_sky");
  p.ring(0, 0, 4, 4, 1, 1, "stone_bricks");
  for (const [x, z] of [[9, 2], [11, 8], [2, 8], [9, 9]] as Array<[number, number]>) p.put(x, 1, z, x % 2 ? "oak_tree" : "cherry_tree");
  p.put(11, 1, 2, "pine_tree").put(0, 1, 10, "birch_tree");
  for (const x of [8, 10]) p.put(x, 1, 6, "bench", 2).put(x, 1, 4, "bench", 0);
  p.put(5, 1, 4, "street_lamp").put(7, 1, 6, "street_lamp");
  for (const [x, z] of [[4, 7], [8, 3], [10, 3], [3, 9], [8, 8]] as Array<[number, number]>) p.put(x, 1, z, (x + z) % 2 ? "flowers_red" : "flowers_yellow");
  p.put(12, 1, 10, "bush").put(12, 1, 0, "bush").put(0, 1, 6, "bush");
  return p;
};

const stadium = (): Plan => {
  const p = new Plan();
  p.fill(3, 1, 3, 19, 1, 13, "color_green");
  p.ring(3, 3, 19, 13, 1, 1, "color_white").fill(11, 1, 3, 11, 1, 13, "color_white");
  const seats = (a: number, z0: number, b: number, z1: number, y: number) => {
    for (let x = a; x <= b; x++) {
      p.put(x, y, z0, "stairs_stone", 0);
      p.put(x, y, z1, "stairs_stone", 2);
    }
    for (let z = z0 + 1; z < z1; z++) {
      p.put(a, y, z, "stairs_stone", 1);
      p.put(b, y, z, "stairs_stone", 3);
    }
  };
  seats(2, 2, 20, 14, 1);
  p.ring(1, 1, 21, 15, 1, 1, "concrete");
  seats(1, 1, 21, 15, 2);
  p.ring(0, 0, 22, 16, 1, 2, "concrete");
  seats(0, 0, 22, 16, 3);
  for (const [x, z] of [[-1, -1], [23, -1], [-1, 17], [23, 17]] as Array<[number, number]>) p.put(x, 1, z, "street_lamp");
  return p;
};

const noodleKiosk = (): Plan => {
  const p = new Plan().ring(0, 0, 5, 3, 1, 2, "dark_planks");
  p.fill(1, 2, 3, 4, 2, 3, "glass_block").put(2, 1, 3, "door_glass");
  p.fill(0, 3, 0, 5, 3, 3, "color_red");
  for (let x = 0; x <= 5; x++) p.put(x, 3, 4, x % 2 ? "awning_red" : "awning_green");
  p.fill(1, 4, 1, 4, 4, 2, "color_white").fill(1, 5, 1, 4, 5, 2, "color_white");
  p.fill(1, 6, 1, 4, 6, 2, "color_yellow");
  p.put(2, 7, 1, "dark_planks").put(3, 7, 2, "dark_planks");
  return p.put(0, 1, 5, "bench").put(5, 1, 5, "street_lamp");
};

const skatePark = (): Plan => {
  const p = new Plan().fill(0, 1, 0, 12, 1, 8, "concrete_panel").fill(6, 1, 0, 6, 1, 8, "color_sky");
  for (const z of [1, 2, 3, 4, 5]) {
    p.put(1, 2, z, "stairs_stone", 1).put(11, 2, z, "stairs_stone", 3);
    p.put(0, 2, z, "dark_concrete").put(12, 2, z, "dark_concrete");
    p.put(0, 3, z, "fence_iron", 1).put(12, 3, z, "fence_iron", 1);
  }
  p.fill(4, 2, 6, 8, 2, 6, "slab_concrete");
  return p.put(0, 1, 9, "street_lamp").put(12, 1, 9, "bench");
};

const greenhouse = (): Plan => {
  const p = new Plan().ring(0, 0, 8, 5, 1, 3, (x, y, z) =>
    y === 1 || ((x === 0 || x === 8) && (z === 0 || z === 5)) ? "verdigris" : "glass_block");
  p.put(4, 1, 5, "door_glass").fill(0, 4, 0, 8, 4, 5, "glass_block");
  p.fill(1, 5, 1, 7, 5, 4, "glass_block").fill(2, 6, 2, 6, 6, 3, "glass_block");
  p.fill(4, 1, 1, 4, 1, 4, "garden_path");
  for (const x of [2, 6]) for (const z of [1, 2, 3, 4]) p.put(x, 1, z, z % 2 ? "flowers_red" : "flowers_yellow");
  return p.put(0, 1, 6, "bush").put(8, 1, 6, "bush");
};

const driveIn = (): Plan => {
  // the cars are parked on paving: a roadway is kept for traffic (vehicles are not placed on it)
  const p = new Plan().fill(0, 1, 0, 12, 1, 10, "asphalt").fill(1, 1, 5, 11, 1, 5, "paving_grey").fill(1, 1, 8, 11, 1, 8, "paving_grey");
  p.fill(1, 1, 0, 1, 3, 0, "dark_concrete").fill(11, 1, 0, 11, 3, 0, "dark_concrete");
  p.fill(1, 4, 0, 11, 9, 0, "dark_concrete").fill(2, 5, 0, 10, 8, 0, "color_white");
  p.fill(2, 5, 0, 10, 5, 0, "color_sky").fill(3, 6, 0, 5, 6, 0, "color_sky").put(8, 7, 0, "color_yellow");
  for (const x of [2, 6, 10]) p.put(x, 2, 5, x === 6 ? "taxi" : "car", 2);
  return p.put(4, 2, 8, "van", 2).put(8, 2, 8, "car", 2).put(13, 1, 7, "food_cart");
};

const helipad = (): Plan => {
  const p = new Plan().ring(0, 0, 8, 8, 1, 6, (x, y, z) =>
    y % 3 === 0 || ((x === 0 || x === 8) && (z === 0 || z === 8)) ? "concrete" : "glass_block");
  p.put(4, 1, 8, "door_glass").fill(0, 7, 0, 8, 7, 8, "dark_concrete");
  p.ring(0, 0, 8, 8, 7, 7, "color_yellow");
  for (const x of [3, 5]) p.fill(x, 7, 2, x, 7, 6, "color_white");
  p.put(4, 7, 4, "color_white");
  for (const x of [0, 8]) for (const z of [0, 8]) p.put(x, 8, z, "floodlight");
  return p;
};

const arcade = (): Plan => {
  const p = new Plan().ring(0, 0, 8, 5, 1, 4, "dark_concrete");
  p.fill(1, 1, 5, 7, 2, 5, "glass_block").put(4, 1, 5, "door_glass");
  p.fill(0, 5, 0, 8, 5, 5, "dark_concrete").fill(0, 3, 5, 8, 3, 5, "neon_cyan");
  p.fill(0, 6, 4, 8, 6, 5, "neon_magenta");
  p.fill(2, 7, 5, 6, 7, 5, "dark_concrete");
  p.put(3, 7, 5, "neon_lime").put(4, 7, 5, "neon_lime").put(5, 7, 5, "neon_lime");
  return p.put(1, 1, 6, "bicycle").put(7, 1, 6, "trash_bin");
};

const aquarium = (): Plan => {
  const p = new Plan().fill(0, 1, 0, 10, 1, 5, "dark_concrete");
  p.ring(0, 0, 10, 5, 2, 6, (x, y, z) => z === 5 && x > 0 && x < 10 && y > 2 && y < 6 ? "" : "glass_block");
  p.fill(1, 2, 1, 9, 2, 4, "color_sky");
  p.ring(0, 0, 10, 5, 7, 7, "neon_cyan");
  p.fill(3, 4, 3, 6, 4, 3, "color_yellow").put(4, 5, 3, "color_yellow");
  p.put(3, 4, 4, "dark_concrete");
  p.put(7, 5, 3, "color_yellow").put(7, 3, 3, "color_yellow").put(7, 4, 3, "color_yellow");
  p.fill(5, 2, 3, 5, 3, 3, "glass_block");
  return p.put(2, 3, 2, "crystal_blue").put(8, 3, 4, "crystal_blue");
};

const launchPad = (): Plan => {
  const p = new Plan().fill(0, 1, 0, 10, 1, 10, "dark_concrete");
  p.ring(1, 1, 9, 9, 1, 1, "color_yellow", true);
  p.fill(4, 2, 4, 6, 9, 6, "color_white").fill(4, 4, 4, 6, 4, 6, "color_red");
  p.fill(3, 2, 5, 7, 3, 5, "color_red").fill(5, 2, 3, 5, 3, 7, "color_red");
  p.put(5, 8, 6, "glass_block").fill(5, 10, 5, 5, 11, 5, "color_red").put(5, 12, 5, "spire_red");
  return p.put(1, 2, 1, "floodlight").put(9, 2, 9, "floodlight");
};

const robot = (): Plan => {
  const p = new Plan().fill(0, 1, 0, 10, 1, 5, "concrete");
  for (const x of [3, 6]) p.fill(x, 2, 2, x + 1, 4, 4, "metal_sheet");
  p.fill(3, 5, 2, 7, 8, 4, "metal_sheet").put(5, 6, 4, "neon_cyan");
  p.fill(1, 7, 3, 9, 8, 3, "metal_sheet").put(1, 7, 4, "neon_magenta").put(9, 7, 4, "neon_magenta");
  p.fill(3, 9, 2, 7, 11, 4, "metal_sheet").put(4, 10, 4, "neon_lime").put(6, 10, 4, "neon_lime");
  return p.put(5, 12, 3, "antenna").put(0, 1, 6, "bench").put(10, 1, 6, "street_lamp");
};

const observatory = (): Plan => {
  const p = new Plan().ring(0, 0, 8, 8, 1, 3, "color_white", true);
  p.put(4, 1, 8, "door_glass").fill(0, 4, 0, 8, 4, 8, "dark_concrete");
  p.ring(1, 1, 7, 7, 5, 5, "metal_sheet", true);
  p.fill(2, 5, 2, 6, 5, 6, "glass_block").fill(2, 6, 2, 6, 6, 6, "glass_block");
  p.fill(3, 7, 3, 5, 7, 5, "glass_block").put(4, 8, 4, "glass_dome");
  p.fill(4, 1, 9, 4, 1, 11, "garden_path");
  return p.put(2, 1, 10, "street_lamp").put(6, 1, 10, "bench");
};

export const INITIAL_IDEA_COUNT = 13;

const gardenSeat = () => new Plan().put(0, 1, 0, "flowers_red").put(1, 1, 0, "bench").put(2, 1, 0, "flowers_yellow");
const flowerCross = () => new Plan().put(1, 1, 1, "garden_path")
  .put(0, 1, 1, "flowers_red").put(2, 1, 1, "flowers_red")
  .put(1, 1, 0, "flowers_yellow").put(1, 1, 2, "flowers_yellow");
const miniShelter = () => new Plan().put(0, 1, 0, "oak_log").put(2, 1, 0, "oak_log")
  .put(0, 2, 0, "oak_log").put(2, 2, 0, "oak_log").fill(0, 3, 0, 2, 3, 0, "oak_planks")
  .put(1, 1, 0, "bench");

export const IDEAS: Idea[] = ([
  { id: "gardenSeat", blocks: gardenSeat().blocks(), effort: "simple" },
  { id: "flowerCross", blocks: flowerCross().blocks(), effort: "simple" },
  { id: "miniShelter", blocks: miniShelter().blocks(), effort: "simple" },
  { id: "cottage", blocks: cottage().blocks(), effort: "simple", home: true },
  { id: "shop", blocks: shop().blocks(), effort: "simple" },
  { id: "modernHouse", blocks: modernHouse().blocks(), effort: "complex", home: true },
  { id: "skyscraper", blocks: skyscraper().blocks(), effort: "complex" },
  { id: "castleTower", blocks: castleTower().blocks(), effort: "complex" },
  { id: "lighthouse", blocks: lighthouse().blocks(), effort: "complex" },
  { id: "windmill", blocks: windmill().blocks(), effort: "simple" },
  { id: "pagoda", blocks: pagoda().blocks(), effort: "complex" },
  { id: "temple", blocks: temple().blocks(), effort: "complex" },
  { id: "pyramid", blocks: pyramid().blocks(), effort: "complex" },
  { id: "fountain", blocks: fountain().blocks(), effort: "simple" },
  { id: "park", blocks: park().blocks(), effort: "simple" },
  { id: "stadium", blocks: stadium().blocks(), effort: "complex" },
  { id: "noodleKiosk", blocks: noodleKiosk().blocks(), effort: "simple" },
  { id: "skatePark", blocks: skatePark().blocks(), effort: "simple" },
  { id: "greenhouse", blocks: greenhouse().blocks(), effort: "simple" },
  { id: "driveIn", blocks: driveIn().blocks(), effort: "complex" },
  { id: "helipad", blocks: helipad().blocks(), effort: "complex" },
  { id: "arcade", blocks: arcade().blocks(), effort: "simple" },
  { id: "aquarium", blocks: aquarium().blocks(), effort: "complex" },
  { id: "launchPad", blocks: launchPad().blocks(), effort: "complex" },
  { id: "robot", blocks: robot().blocks(), effort: "complex" },
  { id: "observatory", blocks: observatory().blocks(), effort: "complex" },
] as Idea[]).map((i) => ({ ...i, blocks: i.blocks.filter((b) => b.type) }));

/** TG_013 stage 1: the tabs of the Ideas panel */
export type IdeaTab = "home" | "simple" | "complex";

/** the plans of one tab: home candidates, then the rest by effort (a home candidate also stays in its effort tab, so ordinary projects remain discoverable) */
export function ideasOfTab(tab: IdeaTab): Idea[] {
  const ideas = IDEAS.filter((i) => (tab === "home" ? i.home : i.effort === tab));
  return tab === "home" ? ideas : ideas.sort((a, b) => a.blocks.length - b.blocks.length);
}

/** the base (the land under the plan) and the height, in blocks */
/** the blocks of a plan and their price at base rates (the land a site still needs comes on top, so this is a lower bound) */
export function ideaCost(idea: Idea): { blocks: number; points: number } {
  let points = 0;
  for (const b of idea.blocks) points += blockType(b.type)?.cost ?? 0;
  return { blocks: idea.blocks.length, points };
}

export function ideaSize(idea: Idea): { width: number; depth: number; height: number } {
  let [x0, x1, z0, z1, h] = [Infinity, -Infinity, Infinity, -Infinity, 0];
  for (const b of idea.blocks) {
    x0 = Math.min(x0, b.x);
    x1 = Math.max(x1, b.x);
    z0 = Math.min(z0, b.z);
    z1 = Math.max(z1, b.z);
    h = Math.max(h, b.y);
  }
  return { width: x1 - x0 + 1, depth: z1 - z0 + 1, height: h };
}
