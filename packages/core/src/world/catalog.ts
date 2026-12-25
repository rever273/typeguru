/**
 * The catalog of block types: the three lists put together in their order, then what is set by id on top of them (prices, unlock groups,
 * achievement and rare pieces, what floats or rests on a floor, the palette tabs).
 */
import type { LetterPrice } from "../letters.js";
import type { BlockCategory, BlockShape, BlockType, PaletteTab } from "./blockTypes.js";
import { addBuildingBlocks } from "./catalogBuilding.js";
import { addDecorBlocks } from "./catalogDecor.js";
import { list } from "./catalogDraft.js";
import { addSpecialBlocks } from "./catalogSpecial.js";
import type { Achievement, UnlockGroup } from "./unlocks.js";

addBuildingBlocks();
addDecorBlocks();
addSpecialBlocks();

// D148: the stones of a pyramid cost like land, so a whole pyramid is affordable (owner's request)
const PRICE_OVERRIDES: Record<string, number> = { sandstone: 10, hieroglyphs: 10, stairs_sandstone: 10, pyramid_sandstone: 10 };
for (const t of list) t.cost = PRICE_OVERRIDES[t.id] ?? t.cost;
// D258: a block is called by the colour of its first surface, but for those where that is the trunk, the frame, the base or the pole
const COLOR_OVERRIDES: Record<string, string> = {
  string_lights: "#fff1b8", satellite: "#2a4a8a", teleporter: "#9affb0", comet: "#d8f4ff", floor_lamp: "#fff1d0", photo_frames: "#f2c08a",
  meteorite: "#ff7a1a", inkwell: "#c9a33a", awning_blue: "#3b6fd6", alien_plant: "#c08aff", rocket: "#d2453a", awning_red: "#d2453a",
  wall_tv: "#6fb8e8", crystal_tree: "#c8a0ff", mushroom_red: "#d2453a", cherry_tree: "#f4a9c4", gramophone: "#f2cf4a", houseplant: "#2f8a3a",
  awning_green: "#3f8a55", window_shutters: "#3f7a5a", oak_tree: "#4caa3f", torch: "#ff5516", mushroom_brown: "#9a6a45", alphabet_tree: "#4fa84a",
  sunflowers: "#f7cf3b", birch_tree: "#8fcf4a", palm_tree: "#3faa4a", pine_tree: "#2f7a4a", wall_sconce: "#fff1d0", armillary_sphere: "#f2cf4a",
  bookshelf: "#b8403a", fountain: "#5fb3d9", flower_bed: "#e0709a", flowers_red: "#e0483e", flowers_yellow: "#f2c832", treasure_chest: "#d9a441",
  bed: "#c8453b", neon_sign: "#4fd8e8", magma_rock: "#f0642a", keyboard_bronze: "#c8853f", keyboard_silver: "#b9c0c9", keyboard_gold: "#e6bd3a",
  keyboard_crystal: "#9fd4ff", crystal_quill: "#e8d48a",
};
for (const t of list) t.color = COLOR_OVERRIDES[t.id] ?? t.color;
// D167: the special pieces and the group of letters each needs (about a third of the catalogue with the letters; the rest is open to everybody)
const UNLOCK_GROUPS: Record<UnlockGroup, readonly string[]> = {
  1: ["fountain", "windmill", "hot_air_balloon", "ferris_wheel", "lighthouse_lamp", "floodlight", "car", "taxi", "van", "bicycle", "sailboat", "traffic_light", "bus_stop", "food_cart"],
  2: ["treasure_chest", "sphinx", "dragon_egg", "rune_stone", "magic_portal", "crystal_purple", "crystal_blue", "crystal_green", "lava", "magma_rock", "pyramid_gold", "dome_gold", "gold_block"],
  3: ["rocket", "satellite", "robot", "teleporter", "telescope", "saucer", "antenna", "energy_pillar", "glass_dome", "hull_dome", "neon_cyan", "neon_magenta", "neon_lime", "alien_plant"],
  4: ["crystal_tree", "meteorite", "obsidian", "ice_swan", "christmas_tree", "snowman", "hull_alien"],
};
for (const [group, ids] of Object.entries(UNLOCK_GROUPS)) for (const id of ids) list.find((t) => t.id === id)!.unlock = Number(group) as UnlockGroup;
// D172: the piece each achievement opens (the trophy, the bell, the typewriter and the globe leave their groups of letters for these)
export const ACHIEVEMENT_PIECES: Readonly<Record<Achievement, readonly string[]>> = {
  speed30: ["keyboard_bronze", "bronze_stopwatch"],
  speed50: ["keyboard_silver", "race_flag"],
  speed70: ["keyboard_gold", "golden_lightning"],
  speed100: ["keyboard_crystal", "comet"],
  flawless: ["crystal_quill", "flawless_diamond"],
  streak300: ["golden_trophy", "laurel_wreath"],
  lessons100: ["great_bell", "book_stack"],
  lessons1000: ["typewriter", "wise_owl"],
  chars1m: ["globe", "great_scroll"],
  alphabet: ["alphabet_tree", "abc_blocks"],
};
for (const [a, ids] of Object.entries(ACHIEVEMENT_PIECES)) for (const id of ids) list.find((x) => x.id === id)!.achievement = a as Achievement;
// owner: the letter monuments (and the keyboard of the Easter egg) open with group 2, at 16 letters
for (const t of list) if (t.cat === "letters") t.unlock = 2;
// D191: the letters each rare piece costs per placement: `total` letters, at least `kinds` of them different (about 5–6 letters come a
// day of practice: the first tier in a few days, the last in about a month for one piece)
export const RARE_PRICES: Readonly<Record<string, LetterPrice>> = {
  manhole_cover: { total: 10, kinds: 3 },
  rubber_duck: { total: 12, kinds: 4 },
  kick_scooter: { total: 15, kinds: 5 },
  inkwell: { total: 15, kinds: 5 },
  street_clock: { total: 25, kinds: 6 },
  phone_booth: { total: 30, kinds: 8 },
  vending_machine: { total: 30, kinds: 8 },
  hourglass: { total: 30, kinds: 8 },
  gramophone: { total: 50, kinds: 10 },
  golden_key: { total: 50, kinds: 10 },
  magic_lamp: { total: 60, kinds: 12 },
  grand_piano: { total: 60, kinds: 12 },
  carousel: { total: 100, kinds: 15 },
  armillary_sphere: { total: 100, kinds: 15 },
  royal_crown: { total: 120, kinds: 18 },
  golden_ring: { total: 150, kinds: 20 },
};
for (const [id, price] of Object.entries(RARE_PRICES)) list.find((t) => t.id === id)!.letters = price;
// D163: vehicles may stand on a roadway
for (const t of list) if (["bicycle", "sled", "car", "taxi", "van", "kick_scooter"].includes(t.id)) t.vehicle = true;
// D151: a bridge stands at sea level like land (and only there); D161: so do boats and buoys
export const SEA_LEVEL = new Set<BlockShape>(["bridge", "boat", "sailboat", "buoy"]);
for (const t of list) if (SEA_LEVEL.has(t.shape)) t.terrain = true;

/**
 * D162, D199: what may rest on a floor tile (a pavement, a path, an indoor floor; never a roadway, which is for vehicles): street furniture,
 * furniture, lamps and the pieces that suit a room or a square (a fountain, a piano, a globe, a Christmas tree...)
 */
const ON_FLOOR_SHAPES = new Set<BlockShape>(["bin", "mailbox", "trafficLight", "roadSign", "busStop", "hydrant", "cart", "lamp", "bench", "nameBoard",
  "sofa", "armchair", "table", "chair", "bed", "wardrobe", "fireplace", "floorLamp", "houseplant", "flowerBed", "sunflowers", "picnicTable", "swing", "slide", "bollard", "well", "signpost", "gardenLantern",
  "barrel", "anchor", "snowman", "xmasTree", "gift", "iceSculpture", "letter"]);
const ON_FLOOR_IDS = new Set(["fountain", "treasure_chest", "dragon_egg", "rune_stone", "robot", "telescope", "golden_trophy", "globe", "typewriter", "keyboard_bronze", "keyboard_silver",
  "keyboard_gold", "keyboard_crystal", "crystal_quill", "bronze_stopwatch", "book_stack", "wise_owl", "great_scroll", "abc_blocks", "laurel_wreath", "flawless_diamond",
  "rubber_duck", "inkwell", "street_clock", "phone_booth", "vending_machine", "hourglass", "gramophone", "golden_key", "magic_lamp", "grand_piano", "carousel", "armillary_sphere", "royal_crown", "golden_ring"]);
for (const t of list) if (ON_FLOOR_SHAPES.has(t.shape) || ON_FLOOR_IDS.has(t.id)) t.onFloor = true;

// D199: the palette tabs. By category first, then the pieces that belong with another tab
const TAB_OF: Readonly<Record<BlockCategory, PaletteTab>> = {
  terrain: "terrain", stone: "stoneWood", wood: "stoneWood", construction: "walls", colors: "walls", roads: "floors", architecture: "architecture",
  decor: "facade", nature: "nature", letters: "letters", fantasy: "architecture", space: "architecture", street: "street", harbor: "seaWinter", winter: "seaWinter",
  unique: "unique", rare: "rare", interior: "interior",
};
const TAB_IDS: Readonly<Partial<Record<PaletteTab, readonly string[]>>> = {
  light: ["street_lamp", "floodlight", "torch", "wall_lantern", "wall_lantern_brass", "string_lights", "wall_sconce", "neon_sign", "floor_lamp", "garden_lantern"],
  nature: ["mushroom_red", "mushroom_brown", "alien_plant", "houseplant"],
  street: ["bench"],
  wonders: ["crystal_purple", "crystal_blue", "crystal_green", "magic_portal", "saucer"],
};
for (const t of list) t.tab = TAB_OF[t.cat];
for (const [tab, ids] of Object.entries(TAB_IDS)) for (const id of ids) list.find((x) => x.id === id)!.tab = tab as PaletteTab;
for (const t of list) {
  if (t.tab === "facade" && t.place === "indoor") t.tab = "interior";
  if (t.tab === "interior") t.sub = t.cat === "decor" ? "wall" : "furniture";
  if (t.tab === "nature") t.sub = t.cat === "interior" ? "indoor" : "outdoor";
  if (t.tab === "light") t.sub = t.place ?? (t.cat === "interior" ? "indoor" : "outdoor");
  if (t.cat === "fantasy" || t.id === "volcanic_ash") t.theme = "fantasy";
  if (t.cat === "space" || t.id === "moon_dust" || t.id === "alien_soil") t.theme = "space";
}

export const BLOCK_TYPES: readonly BlockType[] = list;
const byId = new Map(list.map((t) => [t.id, t]));
export const blockType = (id: string): BlockType | undefined => byId.get(id);

/** a short fingerprint of ids and prices: the page compares it with the Worker's to notice a price change */
export const CATALOG_VERSION: string = (() => {
  let h = 2166136261;
  for (const t of list) for (const ch of `${t.id}:${t.cost}:${t.sale === false ? 0 : 1}${t.unlock ? `:u${t.unlock}` : ""}${t.achievement ? `:a${t.achievement}` : ""}${t.letters ? `:l${t.letters.total}/${t.letters.kinds}` : ""};`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h.toString(36);
})();
