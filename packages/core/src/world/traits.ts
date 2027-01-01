/** What a block type is like for the rules: thin, topless, floating, a wall, wall decor; asked by its id (an unknown or missing id is none of them). */
import type { BlockCategory, BlockShape, Pattern } from "./blockTypes.js";
import { BLOCK_TYPES, blockType, SEA_LEVEL } from "./catalog.js";
import type { Neighbour } from "./prices.js";

/** thin shapes: nothing stands on them (it would hang in the air above their top) */
export const isFlat = (typeId: string | undefined): boolean => {
  const t = typeId ? blockType(typeId) : undefined;
  return !!t && (t.shape === "floor" || t.shape === "slab" || t.shape === "bridge");
};
/** D162: the height of a floor-shaped block (a road, a pavement, a floor): what rests on it stands this high in the cell below */
export const FLOOR_HEIGHT = 0.125;
export const isFloorShape = (typeId: string | undefined): boolean => blockType(typeId ?? "")?.shape === "floor";
/** D163: a roadway: a floor whose top is asphalt (roads, their markings, crossings, a bike lane) */
const ROADWAY = new Set<Pattern>(["asphalt", "line", "zebra"]);
export const isRoadway = (typeId: string | undefined): boolean => {
  const t = blockType(typeId ?? "");
  return !!t && t.shape === "floor" && ROADWAY.has(t.faces[0]!.p);
};
/** D162, D163: may `typeId` rest on the floor-shaped `floorId`? Vehicles on any floor; street furniture on a pavement or a floor, not on a roadway */
export const restsOnFloor = (typeId: string | undefined, floorId: string | undefined): boolean => {
  const t = blockType(typeId ?? "");
  if (!t || !isFloorShape(floorId)) return false;
  return !!t.vehicle || t.shape === "manhole" || (!!t.onFloor && !isRoadway(floorId));
};

/** D196: a name board, the piece that carries a short text (world_sign_texts) */
export const isNameBoard = (typeId: string | undefined): boolean => blockType(typeId ?? "")?.shape === "nameBoard";
/**
 * D215: blocks only their builder (or an administrator in admin mode) may remove, and the owner of the building they stand on
 * (`mayTakeOffBuilding`): the Worker refuses anybody else's removal and the page says so at once. A new kind of block that must not be taken
 * down by others is added to this list.
 */
export const PROTECTED_TYPES: ReadonlySet<string> = new Set(["name_board"]);
export const isProtectedType = (typeId: string | undefined): boolean => PROTECTED_TYPES.has(typeId ?? "");
/**
 * D219: somebody else's protected piece put on top of one's own building (a board on one's roof) may be taken off by the owner of the block
 * right under it, if that block was there first. The ground is common land, and so is a paving tile lying on it: neither counts as a building.
 */
export const mayTakeOffBuilding = (target: { id: number; y: number }, below: (Neighbour & { type: string }) | undefined): boolean =>
  !!below && below.mine && below.id < target.id && target.y >= 2 && !(target.y === 2 && blockType(below.type)?.shape === "floor");
/** D196: the longest text of a name board, in characters (code points) */
export const SIGN_TEXT_MAX = 32;

/** D151: a bridge deck at sea level */
export const isBridge = (typeId: string | undefined): boolean => blockType(typeId ?? "")?.shape === "bridge";
/** D161: a piece built on the water at sea level (a bridge, a boat, a buoy): it stands where land would and carries nothing but a bridge's flat deck */
export const isSeaLevel = (typeId: string | undefined): boolean => SEA_LEVEL.has(blockType(typeId ?? "")?.shape as BlockShape);
/** a block of land, which carries a building and a tree: a bridge, a boat or a buoy is `terrain` too (it lies at sea level), but carries nothing */
export const isGround = (typeId: string | undefined): boolean => !!blockType(typeId ?? "")?.terrain && !isSeaLevel(typeId);
/** 2026-12-17 (owner): a boat or a buoy floats at most this many cells from land (a square around it, no neighbour needed; a bridge counts as land, another boat does not) */
export const SEA_PIECE_REACH = 4;
/** the pieces that float (boats and buoys, not a bridge): they are limited by the reach above and do not count as land for it */
const FLOATING = new Set<BlockShape>(["boat", "sailboat", "buoy"]);
export const isFloating = (typeId: string | undefined): boolean => FLOATING.has(blockType(typeId ?? "")?.shape as BlockShape);
export const floatingTypeIds = (): string[] => BLOCK_TYPES.filter((t) => FLOATING.has(t.shape)).map((t) => t.id);

/**
 * D148: shapes without a flat top (plants, trees, lamps, spires, pyramid tops, domes, monuments...): nothing stands on them, and they do
 * not go under a block (it would hang above a flower or pierce a tree)
 */
const TOPLESS = new Set<BlockShape>(["treeOak", "treePine", "treeBirch", "treePalm", "bush", "flowers", "boulder", "lamp", "bench", "letter", "keyboard", "roof", "battlement", "spire", "pyramid", "obelisk", "torch", "crystal", "mushroom", "deadTree", "cactus", "dome", "antenna", "saucer", "floodlight", "chimney",
  "bin", "mailbox", "trafficLight", "roadSign", "nameBoard", "busStop", "hydrant", "cart", "bicycle", "boat", "sailboat", "buoy", "anchor", "barrel", "snowman", "xmasTree", "gift", "drift", "iceSculpture", "sled", "car", "taxi", "van",
  "sofa", "armchair", "table", "chair", "bed", "wardrobe", "fireplace", "floorLamp", "houseplant", "flowerBed", "sunflowers", "picnicTable", "swing", "slide", "bollard", "well", "signpost", "gardenLantern",
  "fountain", "windmill", "balloon", "ferrisWheel", "beacon", "chest", "sphinx", "dragonEgg", "runeStone", "bell", "rocket", "satellite", "robot", "teleporter", "telescope", "trophy", "globe", "crystalTree", "meteorite", "typewriter", "quill", "alphabetTree", "stopwatch", "raceFlag", "bolt", "comet", "gem", "laurel", "books", "owl", "scroll", "abcBlocks",
  // 2026-12-16 (owner): nothing stands on a fence (its thin rails carry no block), and a fence does not go under one
  "fence",
  // D207: the rare pieces (D191) are small things like the unique ones: nothing stands on them and they do not go under a block
  "manhole", "duck", "scooter", "inkwell", "streetClock", "phoneBooth", "vending", "hourglass", "gramophone", "goldenKey", "magicLamp", "piano", "carousel", "armillary", "crown", "goldenRing"]);
export const isTopless = (typeId: string | undefined): boolean => {
  const t = typeId ? blockType(typeId) : undefined;
  return !!t && TOPLESS.has(t.shape);
};

/**
 * D158: the nature pieces (all but the hedge, a full block) stand only on a block of land (terrain), at any height: a hill of earth carries
 * a tree. D161: so do the street, harbour and winter pieces (not a crate, a full block, nor what floats at sea level)
 */
const GROUND_CATS = new Set<BlockCategory>(["nature", "street", "harbor", "winter"]);
// (D199: furniture and a houseplant, category "interior", also stand on a block: an upper storey's floor of planks)
export const isGroundOnly = (typeId: string | undefined): boolean => {
  const t = typeId ? blockType(typeId) : undefined;
  // D207: a kick scooter rides the ground like a bicycle, and a manhole cover lies in a road, never on a roof
  return !!t && (GROUND_CATS.has(t.cat) || !!t.vehicle || t.shape === "manhole") && t.shape !== "cube" && !SEA_LEVEL.has(t.shape);
};

/** D225: a chimney stands on a sloping roof piece too: it is drawn with its shaft carried down into the slope */
export const onSlope = (typeId: string | undefined, belowId: string | undefined): boolean =>
  blockType(typeId ?? "")?.shape === "chimney" && blockType(belowId ?? "")?.shape === "roof";

/** D143: wall decor hangs on the wall block behind its cell (local -z turned by `rot` quarter turns) */
export const isWallDecor = (typeId: string | undefined): boolean => {
  const t = typeId ? blockType(typeId) : undefined;
  return !!t && t.cat === "decor";
};
/**
 * D154: the place a block takes in its cell. 0 is the whole cell; wall decor takes 1–4, one per wall it can hang on (its turn), so the
 * inner corner of two walls holds a piece on each wall. Two blocks share a cell only when both are decor on different walls.
 */
export const slotOf = (typeId: string | undefined, rot: number): number => (isWallDecor(typeId) ? 1 + (rot & 3) : 0);
export const slotsClash = (a: { type: string; rot: number }, b: { type: string; rot: number }): boolean => {
  const s = slotOf(a.type, a.rot);
  const t = slotOf(b.type, b.rot);
  return s === 0 || t === 0 || s === t;
};
/** the cell offset of the wall a decoration with this turn hangs on */
export const wallBehind = (rot: number): readonly [number, number] => ([[0, -1], [-1, 0], [0, 1], [1, 0]] as const)[rot & 3]!;
/** the turn that makes a decoration face away from a wall whose face points along (nx, nz); null for a top or bottom face */
export const wallRot = (nx: number, nz: number): number | null => (nz > 0 ? 0 : nx > 0 ? 1 : nz < 0 ? 2 : nx < 0 ? 3 : null);
/** what a decoration may hang on: a full block or an arch (not a thin, round or open shape) */
export const isWallSurface = (typeId: string | undefined): boolean => {
  const t = typeId ? blockType(typeId) : undefined;
  return !!t && (t.shape === "cube" || t.shape === "arch");
};
/**
 * D200: may this decoration hang on that block? A wall surface, except that a window or a glass block takes only a window's own dressing
 * (shutters, a window box, an awning, D225: a balcony, which makes a balcony door of it) and a hedge takes nothing: a sconce or a painting on
 * glass or on leaves hangs in the air
 */
const WINDOW_DRESSING = new Set<BlockShape>(["shutters", "planter", "awning", "balcony"]);
export const canHangOn = (decorId: string, wallId: string | undefined): boolean => {
  if (!isWallSurface(wallId)) return false;
  const w = blockType(wallId!)!;
  if (w.cat === "nature") return false;
  const glazed = w.faces.some((f) => f.p === "window" || f.p === "glass");
  return !glazed || WINDOW_DRESSING.has(blockType(decorId)?.shape as BlockShape);
};
