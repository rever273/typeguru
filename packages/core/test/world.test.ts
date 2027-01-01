import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ACHIEVEMENT_PIECES, blockType, isSpecial, unlockProgress, buildFactor, isSeaLevel, isUnlocked, unlockedGroup, unlockNeed, removalKind, removalPrice, type NeighbourAt, isTopless, isNameBoard, restsOnFloor, BLOCK_CATEGORIES, BLOCK_TYPES, PALETTE_GROUPS, canHangOn, buildShapeError, cellKey, chunkOf, findShore, flatError, holdsDecor, isWallDecor, pickCoastChunk, placementError, removalError, slotOf, slotsClash, wallBehind, wallError, wallRot, wallRotAt, floatingAfter, wouldFloat, WORLD, type LandChunk, type MapView } from "../src/world.js";

const mapOf = (cells: Array<[number, number, number]>): MapView => {
  const set = new Set(cells.map(([x, y, z]) => cellKey(x, y, z)));
  return { has: (x, y, z) => set.has(cellKey(x, y, z)), land: cells.filter(([, y]) => y === 0).length };
};

describe("TypeWorld catalog", () => {
  it("has 100-400 unique types with integer prices, every category used, foundations only in terrain", () => {
    expect(BLOCK_TYPES.length).toBeGreaterThanOrEqual(100);
    expect(BLOCK_TYPES.length).toBeLessThanOrEqual(400);
    expect(new Set(BLOCK_TYPES.map((t) => t.id)).size).toBe(BLOCK_TYPES.length);
    for (const t of BLOCK_TYPES) {
      expect(t.id).toMatch(/^[a-z0-9_]{1,40}$/);
      expect(Number.isInteger(t.cost) && t.cost > 0).toBe(true);
      // D151: bridges stand at sea level like land; D161: so do boats and buoys
      expect(t.terrain).toBe(t.cat === "terrain" || isSeaLevel(t.id));
      expect(t.faces.length).toBeGreaterThan(0);
    }
    for (const c of BLOCK_CATEGORIES) expect(BLOCK_TYPES.some((t) => t.cat === c)).toBe(true);
  });
});

describe("TypeWorld rules", () => {
  it("chunks use floor division, also below zero", () => {
    expect([chunkOf(0), chunkOf(15), chunkOf(16), chunkOf(-1), chunkOf(-16), chunkOf(-17)]).toEqual([0, 0, 1, -1, -1, -2]);
  });

  it("checks type, bounds, rotation and ground level", () => {
    expect(buildShapeError("grass", 0, 0, 0, 0)).toBeNull();
    expect(buildShapeError("red_brick", 0, 0, 0, 0)).toBe("TERRAIN_ONLY_AT_GROUND");
    expect(buildShapeError("grass", 0, WORLD.maxY + 1, 0, 0)).toBe("OUT_OF_BOUNDS");
    expect(buildShapeError("grass", WORLD.maxXZ + 1, 0, 0, 0)).toBe("OUT_OF_BOUNDS");
    expect(buildShapeError("grass", 0.5, 0, 0, 0)).toBe("OUT_OF_BOUNDS");
    expect(buildShapeError("grass", 0, 1, 0, 1)).toBeNull();
    expect(buildShapeError("grass", 0, 1, 0, 4)).toBe("ROTATION_INVALID");
    expect(buildShapeError("roof_red", 0, 1, 0, 3)).toBeNull();
    expect(buildShapeError("nope", 0, 1, 0, 0)).toBe("BLOCK_TYPE_INVALID");
  });

  it("mirrors the trigger: centre first, side neighbours for land, foundation and contact above", () => {
    expect(placementError(mapOf([]), "grass", 1, 0, 0, 0)).toBe("FIRST_BLOCK_AT_CENTRE");
    expect(placementError(mapOf([]), "grass", 0, 0, 0, 0)).toBeNull();
    const m = mapOf([[0, 0, 0], [0, 1, 0]]);
    expect(placementError(m, "grass", 1, 0, 1, 0)).toBe("NO_ADJACENT_LAND");
    expect(placementError(m, "grass", 1, 0, 0, 0)).toBeNull();
    expect(placementError(m, "red_brick", 1, 1, 0, 0)).toBe("NO_FOUNDATION");
    expect(placementError(m, "red_brick", 0, 3, 0, 0)).toBe("NO_SUPPORT");
    expect(placementError(m, "red_brick", 0, 2, 0, 0)).toBeNull();
    expect(placementError(m, "red_brick", 0, 1, 0, 0)).toBe("CELL_OCCUPIED");
    expect(removalError(m, 0, 0, 0)).toBe("FOUNDATION_IN_USE");
    expect(removalError(m, 0, 1, 0)).toBeNull();
  });
});

describe("TypeWorld floating and thin blocks (D129)", () => {
  // a pillar on (0,0) up to level 5 and an arm along x at level 5 to x = 3
  const cells: Array<[number, number, number]> = [[0, 0, 0], [1, 0, 0], [2, 0, 0], [3, 0, 0]];
  for (let y = 1; y <= 5; y++) cells.push([0, y, 0]);
  for (let x = 1; x <= 3; x++) cells.push([x, 5, 0]);
  const m = mapOf(cells);
  it("refuses a removal that leaves blocks hanging, allows the free end and the top", () => {
    expect(wouldFloat(m, 0, 3, 0)).toBe(true);
    expect(wouldFloat(m, 0, 5, 0)).toBe(true);
    expect(wouldFloat(m, 1, 5, 0)).toBe(true);
    expect(wouldFloat(m, 3, 5, 0)).toBe(false);
    expect(removalError(m, 3, 5, 0)).toBeNull();
    expect(removalError(m, 0, 2, 0)).toBe("WOULD_FLOAT");
    // the blocks that would hang are named, one detached piece after another, so the page can show them
    const names = (list: Array<[number, number, number]>) => list.map((c) => c.join(",")).sort();
    expect(names(floatingAfter(m, 1, 5, 0))).toEqual(["2,5,0", "3,5,0"]);
    expect(names(floatingAfter(m, 0, 3, 0))).toEqual(["0,4,0", "0,5,0", "1,5,0", "2,5,0", "3,5,0"]);
    expect(floatingAfter(m, 3, 5, 0)).toEqual([]);
    expect(floatingAfter(m, 0, 0, 0)).toEqual([]);
    expect(floatingAfter(m, 0, 3, 0, undefined, 4000, false, 2)).toHaveLength(2);
    // a second support keeps the arm up
    const m2 = mapOf([...cells, [3, 1, 0], [3, 2, 0], [3, 3, 0], [3, 4, 0]]);
    expect(wouldFloat(m2, 0, 3, 0)).toBe(false);
    // blocks left hanging from before the rule can be taken away one by one
    const loose = mapOf([[0, 0, 0], [0, 7, 0], [0, 8, 0]]);
    expect(wouldFloat(loose, 0, 7, 0)).toBe(false);
    // outside the part that was read counts as connected
    expect(wouldFloat(m, 0, 3, 0, (x) => x < 2)).toBe(false);
  });
  it("a piece that reaches past the part that was read is not called floating: its support may be there (D129)", () => {
    // what the Worker has read of a deck on two pillars: one pillar and the cells up to x = 3
    const read = mapOf([[0, 0, 0], [0, 1, 0], [0, 2, 0], [0, 3, 0], [1, 3, 0], [2, 3, 0], [3, 3, 0]]);
    expect(wouldFloat(read, 0, 3, 0, (x) => x <= 3)).toBe(false);
    // the same arm held at one end, read to its end, is still refused
    expect(wouldFloat(read, 0, 3, 0, (x) => x <= 8)).toBe(true);
  });
  it("nothing on a road or slab, no road under a block", () => {
    const types = new Map([[cellKey(0, 1, 0), "asphalt"], [cellKey(1, 2, 0), "red_brick"]]);
    const map = { typeAt: (x: number, y: number, z: number) => types.get(cellKey(x, y, z)) };
    expect(flatError(map, "red_brick", 0, 2, 0)).toBe("ON_FLAT");
    expect(flatError(map, "slab_stone", 1, 1, 0)).toBe("FLAT_UNDER_BLOCK");
    expect(flatError(map, "red_brick", 1, 1, 0)).toBeNull();
    expect(buildShapeError("red_brick", 0, WORLD.maxY + 1, 0, 0)).toBe("OUT_OF_BOUNDS");
  });

  it("D148: nothing on flowers, trees, spires or pyramid tops; those not under a block; a fence or a column still carries one", () => {
    const types = new Map([[cellKey(0, 1, 0), "flowers_red"], [cellKey(1, 1, 0), "oak_tree"], [cellKey(2, 1, 0), "pyramid_sandstone"], [cellKey(3, 1, 0), "column_white"], [cellKey(4, 2, 0), "red_brick"], [cellKey(5, 2, 0), "ivy"]]);
    const map = { typeAt: (x: number, y: number, z: number) => types.get(cellKey(x, y, z)) };
    for (const x of [0, 1, 2]) expect(flatError(map, "red_brick", x, 2, 0)).toBe("NOTHING_ON_TOP");
    expect(flatError(map, "red_brick", 3, 2, 0)).toBeNull();
    expect(flatError(map, "flowers_yellow", 4, 1, 0)).toBe("TOPLESS_UNDER_BLOCK");
    expect(flatError(map, "red_brick", 4, 1, 0)).toBeNull();
    // wall decor above is no block standing on it
    expect(flatError(map, "flowers_yellow", 5, 1, 0)).toBeNull();
    expect(isTopless("oak_tree") && isTopless("spire_red") && !isTopless("red_brick")).toBe(true);
    // 2026-12-16: nothing stands on a fence, and a fence does not go under a block
    const fenced = { typeAt: (x: number, y: number, z: number) => (x === 0 && y === 1 && z === 0 ? "fence_iron" : undefined) };
    expect(flatError(fenced, "stone", 0, 2, 0)).toBe("NOTHING_ON_TOP");
    expect(isTopless("fence_wood") && isTopless("fence_iron")).toBe(true);
  });

  it("D143: wall decor faces away from its wall, needs a full block behind it and may hang above a floor", () => {
    expect(isWallDecor("wall_clock")).toBe(true);
    expect(isWallDecor("red_brick")).toBe(false);
    // a turn and the wall behind it agree in both directions
    for (const [nx, nz] of [[0, 1], [1, 0], [0, -1], [-1, 0]] as const) {
      const r = wallRot(nx, nz)!;
      expect(wallBehind(r)).toEqual([0 - nx || 0, 0 - nz || 0]);
    }
    expect(wallRot(0, 0)).toBeNull();
    const types = new Map([[cellKey(0, 2, 0), "red_brick"], [cellKey(0, 1, 1), "sidewalk"], [cellKey(1, 2, 1), "column_white"], [cellKey(0, 3, 1), "slab_stone"]]);
    const map = { has: (x: number, y: number, z: number) => types.has(cellKey(x, y, z)), typeAt: (x: number, y: number, z: number) => types.get(cellKey(x, y, z)) };
    expect(wallError(map, "ivy", 0, 2, 1, 0)).toBeNull();
    expect(wallError(map, "ivy", 0, 2, 1, 2)).toBe("NO_WALL");
    expect(wallError(map, "ivy", 0, 2, 1, 3)).toBe("NO_WALL");
    expect(wallError(map, "red_brick", 0, 2, 1, 2)).toBeNull();
    expect(wallRotAt(map, 0, 2, 1, 2)).toBe(0);
    // a floor under a decoration is fine both ways; a full block over the floor needs a wall beside it (D206)
    expect(flatError(map, "ivy", 0, 2, 1)).toBeNull();
    expect(flatError(map, "red_brick", 0, 2, 1)).toBeNull();
    expect(flatError({ typeAt: (x, y, z) => (cellKey(x, y, z) === cellKey(0, 1, 1) ? "sidewalk" : undefined) }, "red_brick", 0, 2, 1)).toBe("ON_FLAT");
    expect(flatError({ typeAt: (x, y, z) => (cellKey(x, y, z) === cellKey(0, 2, 1) ? "ivy" : undefined) }, "sidewalk", 0, 1, 1)).toBeNull();
  });

  it("D144: a wall with decor hanging on it cannot be removed; one the decor only touches can", () => {
    const blocks = new Map<string, [string, number]>([
      [cellKey(0, 0, 0), ["grass", 0]],
      [cellKey(0, 0, 1), ["grass", 0]],
      [cellKey(1, 0, 0), ["grass", 0]],
      [cellKey(0, 1, 0), ["red_brick", 0]],
      [cellKey(1, 1, 0), ["red_brick", 0]],
      // hangs on (0, 1, 0): rot 0 has its wall at -z
      [cellKey(0, 1, 1), ["shop_sign", 0]],
    ]);
    const map: MapView = {
      has: (x, y, z) => blocks.has(cellKey(x, y, z)),
      typeAt: (x, y, z) => blocks.get(cellKey(x, y, z))?.[0],
      rotAt: (x, y, z) => blocks.get(cellKey(x, y, z))?.[1],
      land: 3,
    };
    expect(holdsDecor({ typeAt: map.typeAt!, rotAt: map.rotAt! }, 0, 1, 0)).toBe(true);
    expect(removalError(map, 0, 1, 0)).toBe("HOLDS_DECOR");
    expect(removalError(map, 1, 1, 0)).toBeNull();
    // the same sign turned to hang elsewhere: the brick holds nothing
    blocks.set(cellKey(0, 1, 1), ["shop_sign", 1]);
    expect(removalError(map, 0, 1, 0)).toBeNull();
  });
});

describe("TypeWorld first view", () => {
  it("an empty world has no coast; a long thin island opens at its side near the middle, not at an end", () => {
    expect(pickCoastChunk([], 1)).toBeNull();
    // land along x from chunk -6 to 6, one chunk wide (cz = 0)
    const island: LandChunk[] = [];
    for (let cx = -6; cx <= 6; cx++) island.push({ cx, cz: 0, land: 256 });
    for (const seed of [0, 1, 2, 3, 7]) {
      const pick = pickCoastChunk(island, seed)!;
      expect(Math.abs(pick.cx)).toBeLessThanOrEqual(1);
    }
  });

  it("finds a real shore cell, also with negative cells", () => {
    const cells: Array<[number, number, number]> = [];
    for (let x = -16; x < 0; x++) for (let z = -16; z < 0; z++) cells.push([x, 0, z]);
    const m = mapOf(cells);
    const shore = findShore(m, -1, -1, [-1, 0])!;
    expect(shore.x).toBe(-16);
    expect(m.has(shore.x - 1, 0, shore.z)).toBe(false);
    expect(findShore(mapOf([]), 0, 0, [1, 0])).toBeNull();
  });
});

describe("D151: fair prices around other people's buildings, bridges", () => {
  const brick = blockType("red_brick")!;
  // a little map: id and whether the person acting built it, by cell
  const mapOf = (cells: Record<string, { id: number; mine: boolean }>): NeighbourAt => (x, y, z) => cells[`${x},${y},${z}`];

  it("removing somebody else's later addition onto one's own building costs the build price; anything else of others costs 3x", () => {
    const target = { id: 50, x: 0, y: 2, z: 0, type: "red_brick", rot: 0 };
    // on top of my older block
    expect(removalKind(target, false, mapOf({ "0,1,0": { id: 10, mine: true } }))).toBe("restore");
    // my block below is newer than theirs: they were there first
    expect(removalKind(target, false, mapOf({ "0,1,0": { id: 60, mine: true } }))).toBe("foreign");
    // between two of my blocks on its level
    expect(removalKind(target, false, mapOf({ "1,2,0": { id: 10, mine: true }, "-1,2,0": { id: 11, mine: true } }))).toBe("restore");
    expect(removalKind(target, false, mapOf({ "1,2,0": { id: 10, mine: true } }))).toBe("foreign");
    // on the first level the land below is common: one side of mine is not enough
    expect(removalKind({ ...target, y: 1 }, false, mapOf({ "0,0,0": { id: 1, mine: true }, "1,1,0": { id: 2, mine: true } }))).toBe("foreign");
    // wall decor on my wall
    const [dx, dz] = wallBehind(0);
    expect(removalKind({ ...target, type: "ivy" }, false, mapOf({ [`${dx},2,${dz}`]: { id: 5, mine: true } }))).toBe("restore");
    // only the wall counts for decor: on somebody else's wall it is theirs, whatever of mine is below it or beside it
    expect(removalKind({ ...target, type: "ivy" }, false, mapOf({ [`${dx},2,${dz}`]: { id: 60, mine: false }, "0,1,0": { id: 10, mine: true }, "1,2,0": { id: 11, mine: true }, "-1,2,0": { id: 12, mine: true } }))).toBe("foreign");
    // one's own block is always "own"
    expect(removalKind(target, true, mapOf({}))).toBe("own");
    expect(removalPrice(brick, "own")).toBe(Math.ceil(brick.cost / 2));
    expect(removalPrice(brick, "restore")).toBe(brick.cost);
    expect(removalPrice(brick, "foreign")).toBe(brick.cost * 3);
  });

  it("building onto somebody else's building costs twice; on the land, beside it or on one's own it costs the plain price", () => {
    expect(buildFactor("red_brick", 0, 2, 0, 0, mapOf({ "0,1,0": { id: 1, mine: false } }))).toBe(2);
    expect(buildFactor("red_brick", 0, 2, 0, 0, mapOf({ "0,1,0": { id: 1, mine: true } }))).toBe(1);
    expect(buildFactor("red_brick", 0, 1, 0, 0, mapOf({ "0,0,0": { id: 1, mine: false } }))).toBe(1);
    expect(buildFactor("red_brick", 0, 2, 0, 0, mapOf({ "1,2,0": { id: 1, mine: false } }))).toBe(1);
    const [dx, dz] = wallBehind(0);
    expect(buildFactor("ivy", 0, 1, 0, 0, mapOf({ [`${dx},1,${dz}`]: { id: 1, mine: false } }))).toBe(2);
  });

  it("a bridge is built only at sea level, counts as land for new land and carries nothing", () => {
    const land = new Set(["0,0,0"]);
    const map = { has: (x: number, y: number, z: number) => land.has(`${x},${y},${z}`), typeAt: (x: number, y: number, z: number) => (land.has(`${x},${y},${z}`) ? (x === 1 ? "bridge_wood" : "grass") : undefined), land: 1 };
    expect(buildShapeError("bridge_wood", 1, 0, 0, 1)).toBeNull();
    expect(buildShapeError("bridge_wood", 1, 1, 0, 0)).toBe("BRIDGE_AT_SEA_LEVEL");
    expect(placementError(map, "bridge_wood", 1, 0, 0, 0)).toBeNull();
    land.add("1,0,0");
    // the next bridge cell, or land, may follow a bridge
    expect(placementError({ ...map, land: 2 }, "bridge_wood", 2, 0, 0, 0)).toBeNull();
    expect(placementError({ ...map, land: 2 }, "grass", 2, 0, 0, 0)).toBeNull();
    expect(flatError(map, "red_brick", 1, 1, 0)).toBe("ON_FLAT");
    expect(flatError(map, "red_brick", 0, 1, 0)).toBeNull();
    // an administrator may start land anywhere
    expect(placementError({ ...map, land: 2 }, "grass", 9, 0, 9, 0)).toBe("NO_ADJACENT_LAND");
    expect(placementError({ ...map, land: 2 }, "grass", 9, 0, 9, 0, true)).toBeNull();
  });
});

describe("D154: decor on two walls of a cell", () => {
  it("shares a cell only with decor on another wall, and every piece holds its own wall", () => {
    const blocks = new Map<string, Array<[string, number]>>([
      [cellKey(1, 0, 1), [["grass", 0]]],
      [cellKey(1, 1, 0), [["red_brick", 0]]],
      [cellKey(0, 1, 1), [["red_brick", 0]]],
      [cellKey(1, 1, 1), [["ivy", 0]]],
    ]);
    const map: MapView = {
      has: (x, y, z) => blocks.has(cellKey(x, y, z)),
      typeAt: (x, y, z) => blocks.get(cellKey(x, y, z))?.[0]?.[0],
      rotAt: (x, y, z) => blocks.get(cellKey(x, y, z))?.[0]?.[1],
      decorRots: (x, y, z) => (blocks.get(cellKey(x, y, z)) ?? []).filter(([t]) => isWallDecor(t)).map(([, r]) => r),
      land: 4,
    };
    expect(placementError(map, "painting_landscape", 1, 1, 1, 1)).toBeNull();
    expect(placementError(map, "wall_clock", 1, 1, 1, 0)).toBe("CELL_OCCUPIED");
    expect(placementError(map, "red_brick", 1, 1, 1, 0)).toBe("CELL_OCCUPIED");
    // without the list of pieces a page keeps the old rule
    expect(placementError({ ...map, decorRots: undefined }, "painting_landscape", 1, 1, 1, 1)).toBe("CELL_OCCUPIED");
    blocks.set(cellKey(1, 1, 1), [["ivy", 0], ["painting_landscape", 1]]);
    expect(removalError(map, 0, 1, 1)).toBe("HOLDS_DECOR");
    expect(removalError(map, 1, 1, 0)).toBe("HOLDS_DECOR");
    // a block held up only by the corner cell: either piece may go while the other stays
    blocks.set(cellKey(1, 2, 1), [["red_brick", 0]]);
    expect(removalError({ ...map, decorRots: undefined }, 1, 1, 1)).toBe("WOULD_FLOAT");
    expect(removalError(map, 1, 1, 1)).toBeNull();
    expect(slotOf("ivy", 2)).toBe(3);
    expect(slotOf("red_brick", 2)).toBe(0);
    expect(slotsClash({ type: "ivy", rot: 0 }, { type: "ivy", rot: 1 })).toBe(false);
    expect(slotsClash({ type: "ivy", rot: 0 }, { type: "wall_clock", rot: 0 })).toBe(true);
    expect(slotsClash({ type: "ivy", rot: 0 }, { type: "red_brick", rot: 1 })).toBe(true);
  });

  it("migration 0029 marks the wall decor of the catalog (all 26 at the time; later types get their slot from the Worker)", () => {
    const sql = readFileSync(new URL("../../../migrations/0029_world_decor_slots.sql", import.meta.url), "utf8");
    const listed = [...sql.match(/WHERE type IN \(([^)]*)\)/)![1]!.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort();
    expect(listed.length).toBe(26);
    expect(listed.every((id) => isWallDecor(id))).toBe(true);
  });
});

describe("D158: nature pieces stand on the land", () => {
  const at = (cells: Record<string, string>) => ({ typeAt: (x: number, y: number, z: number) => cells[`${x},${y},${z}`] });
  it("trees, plants, lamps and benches only on a block of land, at any height; a hedge is a block", () => {
    expect(buildShapeError("oak_tree", 0, 5, 0, 0)).toBeNull();
    expect(flatError(at({ "0,0,0": "grass" }), "oak_tree", 0, 1, 0)).toBeNull();
    // a hill of earth carries a tree
    expect(flatError(at({ "0,4,0": "dirt" }), "oak_tree", 0, 5, 0)).toBeNull();
    // beside a wall in the air, on a wall, on a roof of planks
    expect(flatError(at({}), "oak_tree", 0, 5, 0)).toBe("ON_GROUND_ONLY");
    expect(flatError(at({ "0,1,0": "red_brick" }), "street_lamp", 0, 2, 0)).toBe("ON_GROUND_ONLY");
    expect(flatError(at({ "0,2,0": "red_brick" }), "hedge", 0, 3, 0)).toBeNull();
    expect(flatError(at({ "0,2,0": "red_brick" }), "crystal_blue", 0, 3, 0)).toBeNull();
  });
});

describe("D161: street, harbour and winter pieces", () => {
  const at = (cells: Record<string, string>) => ({ typeAt: (x: number, y: number, z: number) => cells[`${x},${y},${z}`] });
  const sea = (cells: string[]): MapView => {
    const set = new Set(cells);
    return { has: (x, y, z) => set.has(`${x},${y},${z}`), typeAt: (x, y, z) => (set.has(`${x},${y},${z}`) ? (x === 1 && y === 0 ? "rowboat" : "grass") : undefined), land: set.size };
  };
  it("adds twenty types in three new categories, each with a price", () => {
    const fresh = BLOCK_TYPES.filter((t) => t.cat === "street" || t.cat === "harbor" || t.cat === "winter");
    expect(fresh).toHaveLength(31); // D164: plus three cars; D196: plus the name board; D199: seven park and yard pieces
    for (const c of ["street", "harbor", "winter"] as const) expect(BLOCK_CATEGORIES).toContain(c);
    for (const t of fresh) expect(t.cost).toBeGreaterThan(0);
  });
  it("D196: a name board stands on land or a pavement, carries nothing and holds a text", () => {
    expect(isNameBoard("name_board")).toBe(true);
    expect(blockType("name_board")?.cost).toBe(50);
    expect(isNameBoard("road_sign")).toBe(false);
    expect(isTopless("name_board")).toBe(true);
    expect(flatError(at({ "0,0,0": "grass" }), "name_board", 0, 1, 0)).toBeNull();
    expect(flatError(at({ "0,1,0": "red_brick" }), "name_board", 0, 2, 0)).toBe("ON_GROUND_ONLY");
    expect(restsOnFloor("name_board", "sidewalk")).toBe(true);
    expect(restsOnFloor("name_board", "asphalt")).toBe(false);
  });
  it("boats and buoys float at sea level near land, and nothing stands on them", () => {
    for (const id of ["rowboat", "sailboat", "buoy"]) {
      expect(buildShapeError(id, 1, 0, 0, 0)).toBeNull();
      expect(buildShapeError(id, 1, 1, 0, 0)).toBe("ON_WATER_ONLY");
    }
    expect(placementError(sea(["0,0,0"]), "rowboat", 1, 0, 0, 0)).toBeNull();
    expect(placementError(sea(["0,0,0"]), "rowboat", 3, 0, 0, 0)).toBeNull();
    expect(placementError(sea(["0,0,0"]), "rowboat", 5, 0, 0, 0)).toBe("TOO_FAR_FROM_LAND");
    expect(placementError(sea(["0,0,0", "1,0,0"]), "red_brick", 1, 1, 0, 0)).toBe("NOTHING_ON_TOP");
  });
  it("a boat or a buoy floats anywhere within four cells of land, no neighbour needed; another boat does not count as land, a bridge does", () => {
    const world = (cells: Record<string, string>): MapView => ({ has: (x, y, z) => `${x},${y},${z}` in cells, typeAt: (x, y, z) => cells[`${x},${y},${z}`], land: Object.keys(cells).length });
    const coast = world({ "0,0,0": "grass" });
    for (const id of ["rowboat", "sailboat", "buoy"]) {
      expect(placementError(coast, id, 1, 0, 0, 0)).toBeNull();
      expect(placementError(coast, id, 4, 0, 0, 0)).toBeNull();
      expect(placementError(coast, id, 4, 0, 4, 0)).toBeNull();
      expect(placementError(coast, id, 5, 0, 0, 0)).toBe("TOO_FAR_FROM_LAND");
      expect(placementError(coast, id, -3, 0, 5, 0)).toBe("TOO_FAR_FROM_LAND");
    }
    // another boat is not land: a boat at 4 does not carry the next one to 8
    const chain = world({ "0,0,0": "grass", "4,0,0": "rowboat" });
    expect(placementError(chain, "rowboat", 5, 0, 0, 0)).toBe("TOO_FAR_FROM_LAND");
    // the end of a bridge is land: a boat floats four cells past it
    const bridge = world({ "0,0,0": "grass", "1,0,0": "bridge_wood", "2,0,0": "bridge_wood", "3,0,0": "bridge_wood" });
    expect(placementError(bridge, "rowboat", 7, 0, 0, 0)).toBeNull();
    expect(placementError(bridge, "rowboat", 8, 0, 0, 0)).toBe("TOO_FAR_FROM_LAND");
    // land itself still has to touch land; the administrator is free
    expect(placementError(coast, "grass", 2, 0, 0, 0)).toBe("NO_ADJACENT_LAND");
    expect(placementError(coast, "rowboat", 9, 0, 0, 0, true)).toBeNull();
  });
  it("street, harbour and winter things stand on land; a crate is a block that stacks anywhere", () => {
    for (const id of ["traffic_light", "barrel", "snowman", "christmas_tree"]) {
      expect(flatError(at({ "0,0,0": "grass" }), id, 0, 1, 0)).toBeNull();
      expect(flatError(at({ "0,3,0": "snow" }), id, 0, 4, 0)).toBeNull();
      expect(flatError(at({ "0,3,0": "red_brick" }), id, 0, 4, 0)).toBe("ON_GROUND_ONLY");
    }
    expect(flatError(at({ "0,3,0": "red_brick" }), "wooden_crate", 0, 4, 0)).toBeNull();
    expect(flatError(at({ "0,1,0": "wooden_crate" }), "wooden_crate", 0, 2, 0)).toBeNull();
    expect(isTopless("snowman")).toBe(true);
  });
});

describe("D162: street furniture on a pavement", () => {
  const at = (cells: Record<string, string>) => ({ typeAt: (x: number, y: number, z: number) => cells[`${x},${y},${z}`] });
  it("a bus stop, a traffic light, a lamp or a bench stands on a pavement, a road or a floor; other things do not", () => {
    for (const id of ["bus_stop", "traffic_light", "street_lamp", "bench", "fire_hydrant"]) {
      expect(flatError(at({ "0,1,0": "sidewalk" }), id, 0, 2, 0)).toBeNull();
      expect(flatError(at({ "0,4,0": "sidewalk" }), id, 0, 5, 0)).toBeNull();
    }
    expect(flatError(at({ "0,1,0": "sidewalk" }), "oak_tree", 0, 2, 0)).toBe("ON_FLAT");
    expect(flatError(at({ "0,1,0": "sidewalk" }), "red_brick", 0, 2, 0)).toBe("ON_FLAT");
    expect(flatError(at({ "0,1,0": "slab_stone" }), "bus_stop", 0, 2, 0)).toBe("ON_FLAT");
    expect(flatError(at({ "0,1,0": "red_brick" }), "bus_stop", 0, 2, 0)).toBe("ON_GROUND_ONLY");
    // D206: above a floor tile a block hangs on a wall beside it (not on a road, not beside a thin floor or decor), at its normal height
    expect(flatError(at({ "0,1,0": "sidewalk" }), "stairs_wood", 0, 2, 0)).toBe("ON_FLAT");
    expect(flatError(at({ "0,1,0": "oak_parquet", "1,2,0": "red_brick" }), "stairs_wood", 0, 2, 0)).toBeNull();
    expect(flatError(at({ "0,1,0": "oak_parquet", "0,2,1": "red_brick" }), "red_brick", 0, 2, 0)).toBeNull();
    expect(flatError(at({ "0,1,0": "oak_parquet", "1,2,0": "stairs_wood" }), "stairs_wood", 0, 2, 0)).toBeNull();
    expect(flatError(at({ "0,1,0": "oak_parquet", "1,2,0": "oak_parquet" }), "stairs_wood", 0, 2, 0)).toBe("ON_FLAT");
    expect(flatError(at({ "0,1,0": "asphalt", "1,2,0": "red_brick" }), "stairs_wood", 0, 2, 0)).toBe("ON_FLAT");
    expect(flatError(at({ "0,1,0": "slab_stone", "1,2,0": "red_brick" }), "stairs_wood", 0, 2, 0)).toBe("ON_FLAT");
    expect(restsOnFloor("stairs_wood", "sidewalk")).toBe(false);
    // what rests on a floor takes its tile afterwards too: the same in either order
    for (const piece of ["chair", "bench", "bicycle"]) {
      expect(flatError(at({ "0,1,0": "oak_parquet" }), piece, 0, 2, 0)).toBeNull();
      expect(flatError(at({ "0,2,0": piece }), "oak_parquet", 0, 1, 0, true)).toBeNull();
      expect(flatError(at({ "0,2,0": piece }), "oak_parquet", 0, 1, 0)).toBe("FLAT_UNDER_BLOCK");
    }
    // but no roadway under traffic, in this order either
    for (const vehicle of ["car", "taxi", "van"]) {
      expect(flatError(at({ "0,2,0": vehicle }), "asphalt", 0, 1, 0, true), vehicle).toBe("FLAT_UNDER_BLOCK");
      expect(flatError(at({ "0,2,0": vehicle }), "oak_parquet", 0, 1, 0, true), vehicle).toBeNull();
    }
    // and the other way round: a floor tile goes under a block hanging on a wall, not under one standing alone
    expect(flatError(at({ "0,2,0": "stairs_wood", "1,2,0": "red_brick" }), "oak_parquet", 0, 1, 0)).toBeNull();
    expect(flatError(at({ "0,2,0": "stairs_wood" }), "oak_parquet", 0, 1, 0)).toBe("FLAT_UNDER_BLOCK");
    expect(flatError(at({ "0,2,0": "stairs_wood", "1,2,0": "red_brick" }), "asphalt", 0, 1, 0)).toBe("FLAT_UNDER_BLOCK");
    // D207: a manhole cover lies in a road or a pavement; it and a kick scooter stay off roofs, like a bicycle
    expect(flatError(at({ "0,1,0": "asphalt" }), "manhole_cover", 0, 2, 0)).toBeNull();
    expect(flatError(at({ "0,1,0": "sidewalk" }), "manhole_cover", 0, 2, 0)).toBeNull();
    expect(flatError(at({ "0,1,0": "red_brick" }), "manhole_cover", 0, 2, 0)).toBe("ON_GROUND_ONLY");
    expect(flatError(at({ "0,1,0": "red_brick" }), "kick_scooter", 0, 2, 0)).toBe("ON_GROUND_ONLY");
    expect(flatError(at({ "0,1,0": "asphalt" }), "kick_scooter", 0, 2, 0)).toBeNull();
    expect(flatError(at({ "0,1,0": "asphalt" }), "rubber_duck", 0, 2, 0)).toBe("ON_FLAT");
    // D207: nothing stands on a rare piece, and none goes under a block
    for (const id of ["rubber_duck", "grand_piano", "manhole_cover", "kick_scooter", "golden_ring"]) {
      expect(flatError(at({ "0,1,0": id }), "red_brick", 0, 2, 0)).toBe("NOTHING_ON_TOP");
      expect(flatError(at({ "0,2,0": "red_brick" }), id, 0, 1, 0)).toBe("TOPLESS_UNDER_BLOCK");
    }
    expect(blockType("wooden_crate")!.faces[0]!.p).toBe("crate");
  });

  it("D163: only a vehicle stands on a roadway; it also stands on a pavement", () => {
    for (const road of ["asphalt", "asphalt_line", "crosswalk"]) {
      for (const id of ["bus_stop", "traffic_light", "street_lamp", "bench", "food_cart"]) expect(flatError(at({ "0,1,0": road }), id, 0, 2, 0)).toBe("ON_FLAT");
      for (const id of ["bicycle", "sled"]) expect(flatError(at({ "0,1,0": road }), id, 0, 2, 0)).toBeNull();
      for (const id of ["car", "taxi", "van"]) {
        expect(flatError(at({ "0,1,0": road }), id, 0, 2, 0)).toBe("ON_FLAT");
        expect(flatError(at({ "0,1,0": "paving_grey" }), id, 0, 2, 0)).toBeNull();
      }
    }
    for (const id of ["bicycle", "sled"]) expect(flatError(at({ "0,1,0": "sidewalk" }), id, 0, 2, 0)).toBeNull();
    expect(flatError(at({ "0,1,0": "slab_stone" }), "bicycle", 0, 2, 0)).toBe("ON_FLAT");
  });
  it("D165: iron blocks stack into a tower, a floodlight stands on a girder, a girder is not topless", () => {
    const at = (cells: Record<string, string>) => ({ typeAt: (x: number, y: number, z: number) => cells[`${x},${y},${z}`] });
    for (const id of ["iron_block", "iron_lattice", "floodlight"]) expect(blockType(id)).toBeDefined();
    expect(blockType("iron_lattice")!.shape).toBe("lattice");
    expect(isTopless("iron_lattice")).toBe(false);
    expect(isTopless("floodlight")).toBe(true);
    expect(flatError(at({ "0,30,0": "iron_lattice" }), "iron_lattice", 0, 31, 0)).toBeNull();
    expect(flatError(at({ "0,30,0": "iron_lattice" }), "floodlight", 0, 31, 0)).toBeNull();
    expect(flatError(at({ "0,30,0": "iron_block" }), "floodlight", 0, 31, 0)).toBeNull();
    expect(flatError(at({ "0,30,0": "floodlight" }), "iron_block", 0, 31, 0)).toBe("NOTHING_ON_TOP");
    expect(buildShapeError("iron_lattice", 0, 60, 0, 0)).toBeNull();
    expect(buildShapeError("iron_lattice", 0, 61, 0, 0)).toBe("OUT_OF_BOUNDS");
  });
});

describe("D167: special pieces opened by learned letters", () => {
  it("opens a group every 5 letters after the first 6, with 3 practice lessons per letter; about 70% of the catalogue stays open", () => {
    expect([1, 2, 3, 4].map((g) => unlockNeed(g as 1 | 2 | 3 | 4))).toEqual([{ letters: 11, lessons: 15 }, { letters: 16, lessons: 30 }, { letters: 21, lessons: 45 }, { letters: 26, lessons: 60 }]);
    expect(unlockedGroup({ letters: 6, lessons: 500 })).toBe(0);
    // many lessons do not replace letters, and a lowered target speed (letters without lessons) does not open a group either
    expect(unlockedGroup({ letters: 11, lessons: 14 })).toBe(0);
    expect(unlockedGroup({ letters: 11, lessons: 15 })).toBe(1);
    expect(unlockedGroup({ letters: 26, lessons: 59 })).toBe(3);
    expect(unlockedGroup({ letters: 33, lessons: 200 })).toBe(4);
    // (D191: the rare pieces are special too, but paid with letters, not opened by progress)
    const special = BLOCK_TYPES.filter((t) => isSpecial(t) && !t.letters);
    // D172: with the twenty achievement pieces a little under a third of the catalogue is special
    expect(special.length / BLOCK_TYPES.length).toBeLessThan(0.33);
    // the letter monuments open with group 2
    for (const t of BLOCK_TYPES.filter((b) => b.cat === "letters")) expect(t.unlock, t.id).toBe(2);
    // the unique pieces are all special: by groups of letters, and (D172) twenty by achievements, four of them taken from the groups
    const unique = BLOCK_TYPES.filter((t) => t.cat === "unique");
    expect(unique).toHaveLength(36);
    expect(unique.every(isSpecial)).toBe(true);
    expect([1, 2, 3, 4].map((g) => unique.filter((t) => t.unlock === g).length)).toEqual([5, 4, 5, 2]);
    expect(unique.filter((t) => t.achievement)).toHaveLength(20);
    expect(isUnlocked(blockType("fountain")!, { letters: 11, lessons: 15 })).toBe(true);
    expect(isUnlocked(blockType("rocket")!, { letters: 20, lessons: 100 })).toBe(false);
    expect(isUnlocked(blockType("red_brick")!, { letters: 0, lessons: 0 })).toBe(true);
    // nothing stands on a unique piece
    for (const t of unique) expect(isTopless(t.id), t.id).toBe(true);
  });
});

describe("D172: achievement pieces", () => {
  const none = { letters: 0, lessons: 0 };
  it("each achievement opens two pieces, which no group of letters opens", () => {
    for (const [a, ids] of Object.entries(ACHIEVEMENT_PIECES)) for (const id of ids) {
      expect(ids, a).toHaveLength(2);
      const t = blockType(id)!;
      expect(t.achievement, id).toBe(a);
      expect(t.unlock, id).toBeUndefined();
      expect(isUnlocked(t, { letters: 33, lessons: 5000 }), id).toBe(a === "lessons100" || a === "lessons1000");
    }
  });

  it("opens with the measure of the achievement only", () => {
    const silver = blockType("keyboard_silver")!;
    expect(isUnlocked(silver, { ...none, bestWpm: 49.9 })).toBe(false);
    expect(isUnlocked(silver, { ...none, bestWpm: 50 })).toBe(true);
    expect(isUnlocked(blockType("keyboard_bronze")!, { ...none, bestWpm: 50 })).toBe(true);
    expect(isUnlocked(blockType("keyboard_gold")!, { ...none, bestWpm: 50 })).toBe(false);
    expect(isUnlocked(blockType("crystal_quill")!, { ...none, bestAccuracy: 99.6 })).toBe(false);
    expect(isUnlocked(blockType("crystal_quill")!, { ...none, bestAccuracy: 99.99999999 })).toBe(true);
    expect(isUnlocked(blockType("golden_trophy")!, { ...none, bestStreak: 149 })).toBe(false);
    expect(isUnlocked(blockType("golden_trophy")!, { ...none, bestStreak: 150 })).toBe(true);
    expect(isUnlocked(blockType("typewriter")!, { ...none, lessons: 999 })).toBe(false);
    expect(isUnlocked(blockType("globe")!, { ...none, chars: 1_000_000 })).toBe(true);
    expect(isUnlocked(blockType("alphabet_tree")!, { letters: 26, lessons: 0 })).toBe(false);
    expect(isUnlocked(blockType("alphabet_tree")!, { ...none, alphabet: 1 })).toBe(true);
  });

  it("folds the layouts: bests of any, totals of all, a whole alphabet in one layout", () => {
    const row = { letters: 0, lessons: 0, bestWpm: 0, bestAccuracy: 0, bestStreak: 0, chars: 0 };
    const p = unlockProgress([
      { ...row, lang: "en", letters: 25, lessons: 40, bestWpm: 62, bestAccuracy: 98, bestStreak: 120, chars: 9000 },
      { ...row, lang: "ru", letters: 33, lessons: 70, bestWpm: 41, bestAccuracy: 100, bestStreak: 310, chars: 12000 },
    ]);
    expect(p).toEqual({ letters: 33, lessons: 110, bestWpm: 62, bestAccuracy: 100, bestStreak: 310, chars: 21000, alphabet: 1 });
    // 26 letters open in Russian (33 letters) is not the whole alphabet; an unknown layout never is
    expect(unlockProgress([{ ...row, lang: "ru", letters: 26 }, { ...row, lang: "xx", letters: 99 }]).alphabet).toBe(0);
    expect(unlockProgress([{ ...row, lang: "en", letters: 26 }]).alphabet).toBe(1);
    expect(unlockProgress([])).toEqual({ letters: 0, lessons: 0, bestWpm: 0, bestAccuracy: 0, bestStreak: 0, chars: 0, alphabet: 0 });
  });
});

describe("D199: palette tabs, floor rests and the new pieces", () => {
  const at = (cells: Record<string, string>) => ({ typeAt: (x: number, y: number, z: number) => cells[`${x},${y},${z}`] });
  it("every piece on sale sits in one of the palette's tabs", () => {
    const tabs = new Set(PALETTE_GROUPS.flatMap((g) => g.tabs));
    for (const t of BLOCK_TYPES) expect(tabs.has(t.tab), t.id).toBe(true);
    for (const tab of tabs) expect(BLOCK_TYPES.some((t) => t.tab === tab && t.sale !== false), tab).toBe(true);
    expect(blockType("bench")?.tab).toBe("street");
    expect(blockType("street_lamp")?.tab).toBe("light");
    expect(blockType("spire_red")?.tab).toBe("architecture");
    expect(blockType("energy_pillar")).toMatchObject({ tab: "architecture", theme: "space" });
    expect(blockType("column_white")?.theme).toBeUndefined();
    expect(blockType("magic_portal")?.tab).toBe("wonders");
    expect(blockType("houseplant")).toMatchObject({ tab: "nature", sub: "indoor" });
    expect(blockType("painting_landscape")).toMatchObject({ tab: "interior", sub: "wall" });
    expect(blockType("sofa")).toMatchObject({ tab: "interior", sub: "furniture", cat: "interior" });
  });
  it("tabs never change a price: the bench keeps its nature price", () => {
    expect(blockType("bench")?.cost).toBe(20);
    expect(blockType("sofa")?.cost).toBe(15);
  });
  it("furniture and room pieces rest on an indoor floor, never on a roadway; a wall piece hangs on a wall", () => {
    for (const id of ["sofa", "bed", "floor_lamp", "houseplant", "grand_piano", "globe", "christmas_tree", "fountain", "picnic_table"]) {
      expect(restsOnFloor(id, "oak_parquet"), id).toBe(true);
      expect(restsOnFloor(id, "asphalt"), id).toBe(false);
    }
    expect(restsOnFloor("oak_tree", "oak_parquet")).toBe(false);
    expect(flatError(at({ "0,1,0": "oak_parquet" }), "sofa", 0, 2, 0)).toBeNull();
    // furniture may stand on an upper storey of planks; street pieces still need land
    expect(flatError(at({ "0,1,0": "oak_planks" }), "sofa", 0, 2, 0)).toBeNull();
    expect(flatError(at({ "0,1,0": "oak_planks" }), "swing", 0, 2, 0)).toBe("ON_GROUND_ONLY");
    for (const id of ["wall_rug", "wall_rifle", "wall_tv", "neon_sign", "satellite_dish"]) expect(isWallDecor(id), id).toBe(true);
    for (const id of ["sofa", "dining_table", "water_well", "bollard"]) expect(isTopless(id), id).toBe(true);
  });
});

describe("D225: a chimney on a sloping roof", () => {
  it("stands on a roof piece, which may also be put under it; nothing else stands there", () => {
    const at = (cells: Record<string, string>) => ({ typeAt: (x: number, y: number, z: number) => cells[`${x},${y},${z}`] });
    for (const chimney of ["chimney_brick", "chimney_stone", "chimney_dark"]) {
      expect(flatError(at({ "0,3,0": "roof_red" }), chimney, 0, 4, 0)).toBeNull();
      expect(flatError(at({ "0,4,0": chimney }), "roof_thatch", 0, 3, 0)).toBeNull();
    }
    expect(flatError(at({ "0,3,0": "roof_red" }), "red_brick", 0, 4, 0)).toBe("NOTHING_ON_TOP");
    expect(flatError(at({ "0,4,0": "red_brick" }), "roof_red", 0, 3, 0)).toBe("TOPLESS_UNDER_BLOCK");
    expect(flatError(at({ "0,3,0": "street_lamp" }), "chimney_brick", 0, 4, 0)).toBe("NOTHING_ON_TOP");
    expect(flatError(at({ "0,3,0": "chimney_brick" }), "chimney_brick", 0, 4, 0)).toBe("NOTHING_ON_TOP");
  });
});

describe("D200: what a wall piece may hang on", () => {
  it("a window or a glass block takes only its own dressing; a hedge takes nothing; a wall takes anything", () => {
    for (const w of ["window_white", "window_wood", "window_shutters", "glass_block"]) {
      for (const d of ["wall_sconce", "painting_landscape", "wall_lantern", "wall_tv", "ivy", "neon_sign"]) expect(canHangOn(d, w), `${d} on ${w}`).toBe(false);
      for (const d of ["shutters_green", "planter_red", "awning_blue", "balcony_wood", "balcony_iron"]) expect(canHangOn(d, w), `${d} on ${w}`).toBe(true);
    }
    expect(canHangOn("ivy", "hedge")).toBe(false);
    for (const d of ["wall_sconce", "shutters_green", "wall_rug"]) expect(canHangOn(d, "plaster_white"), d).toBe(true);
    expect(wallError({ has: () => true, typeAt: () => "window_white" }, "wall_sconce", 0, 1, 0, 0)).toBe("NO_WALL");
    expect(wallRotAt({ has: () => true, typeAt: (x, _y, z) => (x === 0 && z === -1 ? "window_white" : x === -1 && z === 0 ? "red_brick" : undefined) }, 0, 1, 0, 0, "wall_sconce")).toBe(1);
  });
});
