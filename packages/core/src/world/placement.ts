/** May a block be placed here? The pure rules and the map rules of the database's trigger, for the Worker's checks and the page's preview. */
import { blockType, SEA_LEVEL } from "./catalog.js";
import { SIDES4, WORLD } from "./grid.js";
import { canHangOn, isFlat, isFloating, isFloorShape, isGroundOnly, isRoadway, isSeaLevel, isTopless, isWallDecor, isWallSurface, onSlope, restsOnFloor, SEA_PIECE_REACH, wallBehind } from "./traits.js";

export type WorldRuleCode =
  | "BLOCK_TYPE_INVALID"
  | "OUT_OF_BOUNDS"
  | "ROTATION_INVALID"
  | "TERRAIN_ONLY_AT_GROUND"
  | "CELL_OCCUPIED"
  | "FIRST_BLOCK_AT_CENTRE"
  | "NO_ADJACENT_LAND"
  | "NO_FOUNDATION"
  | "NO_SUPPORT"
  | "FOUNDATION_IN_USE"
  | "ON_FLAT"
  | "FLAT_UNDER_BLOCK"
  | "NO_WALL"
  | "HOLDS_DECOR"
  | "WOULD_FLOAT"
  | "NOTHING_ON_TOP"
  | "TOPLESS_UNDER_BLOCK"
  | "BRIDGE_AT_SEA_LEVEL"
  | "ON_GROUND_ONLY"
  | "ON_WATER_ONLY"
  | "TOO_FAR_FROM_LAND";

/** NO_WALL when a decoration would hang on nothing; without `typeAt` only the presence of a block is checked */
export function wallError(map: Pick<MapView, "has" | "typeAt">, typeId: string, x: number, y: number, z: number, rot: number): WorldRuleCode | null {
  if (!isWallDecor(typeId)) return null;
  const [dx, dz] = wallBehind(rot);
  if (map.typeAt) return canHangOn(typeId, map.typeAt(x + dx, y, z + dz)) ? null : "NO_WALL";
  return map.has(x + dx, y, z + dz) ? null : "NO_WALL";
}
/** a decoration's turn for a cell: the preferred one if a wall is behind it there, else the first turn that has a wall */
export function wallRotAt(map: Pick<MapView, "has" | "typeAt">, x: number, y: number, z: number, preferred: number, typeId = "ivy"): number {
  for (const r of [preferred, 0, 1, 2, 3]) if (!wallError(map, typeId, x, y, z, r)) return r;
  return preferred;
}

/** the checks that need no map: known type on sale, bounds, integer cell, rotation, ground level only for terrain */
export function buildShapeError(typeId: string, x: number, y: number, z: number, rot: number): WorldRuleCode | null {
  const t = blockType(typeId);
  if (!t || t.sale === false) return "BLOCK_TYPE_INVALID";
  if (![x, y, z, rot].every(Number.isInteger) || Math.abs(x) > WORLD.maxXZ || Math.abs(z) > WORLD.maxXZ || y < 0 || y > WORLD.maxY) return "OUT_OF_BOUNDS";
  if (rot < 0 || rot > 3 || (!t.rotatable && rot !== 0)) return "ROTATION_INVALID";
  if (y === 0 && !t.terrain) return "TERRAIN_ONLY_AT_GROUND";
  if (y !== 0 && t.shape === "bridge") return "BRIDGE_AT_SEA_LEVEL";
  if (y !== 0 && SEA_LEVEL.has(t.shape)) return "ON_WATER_ONLY";
  return null;
}

/** what the page knows of the map around a cell */
export interface MapView {
  has(x: number, y: number, z: number): boolean;
  /** the type standing in a cell (for the rules about thin shapes); without it those rules are not checked */
  typeAt?(x: number, y: number, z: number): string | undefined;
  /** the turn of the block in a cell (for wall decor hanging on a block); without it that rule is not checked */
  rotAt?(x: number, y: number, z: number): number | undefined;
  /** D154: the turns of all wall decor in a cell (a cell may hold one per wall); without it only `typeAt`/`rotAt` are read */
  decorRots?(x: number, y: number, z: number): readonly number[];
  /** foundation blocks in the whole world (y = 0) */
  land: number;
}

/** the map rules of migration 0020's trigger, for the local preview (the server decides); `admin` (D151) may start land anywhere */
export function placementError(map: MapView, typeId: string, x: number, y: number, z: number, rot: number, admin = false): WorldRuleCode | null {
  const shape = buildShapeError(typeId, x, y, z, rot);
  if (shape) return shape;
  // D154: decor goes next to decor on another wall of the same cell (`typeAt` names whole-cell blocks first)
  if (map.has(x, y, z) && !(map.decorRots && isWallDecor(typeId) && isWallDecor(map.typeAt?.(x, y, z)) && !map.decorRots(x, y, z).includes(rot))) return "CELL_OCCUPIED";
  if (y === 0 && admin) return null;
  if (map.land === 0) return y === 0 && x === 0 && z === 0 ? null : "FIRST_BLOCK_AT_CENTRE";
  if (y === 0) {
    // a boat or a buoy needs no neighbour: it floats anywhere within reach of land
    if (isFloating(typeId)) {
      for (let dx = -SEA_PIECE_REACH; dx <= SEA_PIECE_REACH; dx++)
        for (let dz = -SEA_PIECE_REACH; dz <= SEA_PIECE_REACH; dz++) if (map.has(x + dx, 0, z + dz) && !(map.typeAt && isFloating(map.typeAt(x + dx, 0, z + dz)))) return null;
      return "TOO_FAR_FROM_LAND";
    }
    return map.has(x + 1, 0, z) || map.has(x - 1, 0, z) || map.has(x, 0, z + 1) || map.has(x, 0, z - 1) ? null : "NO_ADJACENT_LAND";
  }
  if (!map.has(x, 0, z)) return "NO_FOUNDATION";
  const touches = map.has(x, y - 1, z) || map.has(x, y + 1, z) || map.has(x + 1, y, z) || map.has(x - 1, y, z) || map.has(x, y, z + 1) || map.has(x, y, z - 1);
  if (!touches) return "NO_SUPPORT";
  return wallError(map, typeId, x, y, z, rot) ?? flatError(map, typeId, x, y, z, true);
}

/** D206: a full block, an arch or stairs (something that holds a neighbour by its side) stands next to (x, y, z) */
const besideWall = (map: Pick<MapView, "typeAt">, x: number, y: number, z: number): boolean =>
  SIDES4.some(([dx, dz]) => {
    const t = map.typeAt!(x + dx, y, z + dz);
    return isWallSurface(t) || blockType(t ?? "")?.shape === "stairs";
  });

const isTraffic = (typeId: string): boolean => typeId === "car" || typeId === "taxi" || typeId === "van";

/** D129: nothing stands on a road, a floor or a slab, and those are not put under a block (either would leave a gap in the air); D148: the same for shapes without a flat top */
export function flatError(map: Pick<MapView, "typeAt">, typeId: string, x: number, y: number, z: number, byHand = false): WorldRuleCode | null {
  if (!map.typeAt || y < 1) return null;
  // D143: a decoration hangs on its wall, so a floor below it or under it leaves no gap
  const under = isWallDecor(typeId) ? undefined : map.typeAt(x, y - 1, z);
  // the ground level carries blocks, except a bridge (D151), a boat or a buoy (D161)
  const below = y > 1 || isSeaLevel(under) ? under : undefined;
  // D162: street furniture stands on a road, a pavement or a floor (drawn resting on its top)
  const onFloor = restsOnFloor(typeId, below);
  // Existing parked vehicles retain their original support and height. Reserve new road space for traffic.
  if (isRoadway(below) && isTraffic(typeId)) return "ON_FLAT";
  // D206: above a pavement or a floor tile a block may hang on a wall beside it (stairs up a wall indoors), as it may over empty air
  if (isFlat(below) && !onFloor && !(isFloorShape(below) && !isRoadway(below) && besideWall(map, x, y, z))) return "ON_FLAT";
  if (isTopless(below) && !onSlope(typeId, below)) return "NOTHING_ON_TOP";
  // D158: trees, plants, rocks, lamps and benches stand on land (level 1 always does), never on a wall, a roof or beside a wall in the air
  if (y > 1 && isGroundOnly(typeId) && !onFloor && blockType(under ?? "")?.cat !== "terrain") return "ON_GROUND_ONLY";
  const above = map.typeAt(x, y + 1, z);
  if (above === undefined || isWallDecor(above)) return null;
  // D206: the same both ways: a floor tile goes under a block that hangs on a wall beside it
  // a hand build may also lay the tile under what rests on floors, the same in either order. Not the monuments' drawings, which ask without
  // `byHand`: their kept lists number every cell, and one cell more would shift all later ones. No roadway under traffic, as above
  if (isFlat(typeId) && !(byHand && restsOnFloor(above, typeId) && !(isRoadway(typeId) && isTraffic(above))) && !(isFloorShape(typeId) && !isRoadway(typeId) && besideWall(map, x, y + 1, z))) return "FLAT_UNDER_BLOCK";
  if (isTopless(typeId) && !onSlope(above, typeId)) return "TOPLESS_UNDER_BLOCK";
  return null;
}
