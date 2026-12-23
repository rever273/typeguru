import { LETTER_ORDERS } from "./letterOrder.js";
import type { LetterPrice } from "./letters.js";

/**
 * TypeWorld (D126): the shared building world. The catalog of block types and the pure placement rules are here, so the Worker (prices,
 * foundation, rotation and height rules) and the page (shapes, materials, previews) use one source. The database triggers of migration
 * 0020 are the authority for the rules that depend on the map; `placementError` mirrors them for the local preview only.
 */

export const WORLD_GUEST_BUILD_LIMIT = 15; // Also enforced by migration 0044.

export const WORLD = {
  /** cells per chunk side */
  chunk: 16,
  /** highest level a block may be built at (0 = the foundation level; D129: 25 above the ground, no endless pillars; D165: 60, enough for a tall tower) */
  maxY: 60,
  /** the safe horizontal bound (float32 precision in the renderer; land is contiguous from (0,0), so it is never reached in practice) */
  maxXZ: 100_000,
  /** destroying somebody else's block costs this many times the build price */
  destroyFactor: 3,
  /** destroying one's OWN block costs the build price divided by this, rounded up (D140); no daily limit applies to it */
  ownDestroyDivisor: 2,
  /** D148: one's own block removed within this time after its build is taken back as an undo: free, its price returned */
  freeRemovalMs: 60_000,
  /** D148: the server's extra allowance on top of freeRemovalMs (the page sends a removal 5 s after the click, plus the network) */
  freeRemovalGraceMs: 15_000,
  /** D151: removing somebody else's block that was added onto one's own building costs this many times the build price (no daily limit) */
  restoreFactor: 1,
  /** D151: a block put onto somebody else's building (on top of their block, or wall decor on their wall) costs this many times its price */
  onForeignFactor: 2,
} as const;

/** the catalog's own kinds: they set the default price and the placement rules (the palette shows tabs, PALETTE_GROUPS below) */
export type BlockCategory = "terrain" | "stone" | "wood" | "construction" | "colors" | "roads" | "architecture" | "decor" | "nature" | "letters" | "fantasy" | "space" | "street" | "harbor" | "winter" | "unique" | "rare" | "interior";
export const BLOCK_CATEGORIES: readonly BlockCategory[] = ["terrain", "roads", "construction", "architecture", "street", "harbor", "winter", "fantasy", "space", "decor", "stone", "wood", "colors", "nature", "letters", "unique", "rare", "interior"];

/**
 * D199: the palette in three groups of tabs. A tab only shows pieces (price and rules stay with the category), so a bench sits with the
 * street and a castle spire with architecture. `sub` splits a tab under small headings (a plant for a room or for outside).
 */
export type PaletteTab = "terrain" | "stoneWood" | "walls" | "architecture" | "floors" | "facade" | "interior" | "light" | "nature" | "street" | "seaWinter" | "letters" | "unique" | "rare" | "wonders";
export type PaletteSub = "wall" | "furniture" | "indoor" | "outdoor";
export const PALETTE_GROUPS: ReadonlyArray<{ group: "build" | "decor" | "misc"; tabs: readonly PaletteTab[] }> = [
  { group: "build", tabs: ["terrain", "stoneWood", "walls", "architecture", "floors"] },
  { group: "decor", tabs: ["facade", "interior", "light", "nature", "street", "seaWinter"] },
  { group: "misc", tabs: ["letters", "unique", "rare", "wonders"] },
];
/** D199: a piece of a theme carries a coloured mark on its card (an energy pillar is a space piece, unlike a plain column) */
export type BlockTheme = "fantasy" | "space";

export type BlockShape =
  | "cube"
  | "slab"
  | "floor"
  | "stairs"
  | "roof"
  | "panel"
  | "door"
  | "column"
  | "arch"
  | "fence"
  | "treeOak"
  | "treePine"
  | "treeBirch"
  | "treePalm"
  | "bush"
  | "flowers"
  | "boulder"
  | "lamp"
  | "bench"
  | "letter"
  | "keyboard"
  // wall decor (D143): hung on the face of the wall block behind the cell (local -z), facing out (+z)
  | "wallPainting"
  | "wallLamp"
  | "planter"
  | "ivy"
  | "awning"
  | "clock"
  | "banner"
  | "acUnit"
  | "sign"
  | "balcony"
  | "cornice"
  | "drainpipe"
  | "garland"
  | "shelf"
  | "shutters"
  // castles, ancient worlds, volcanoes and space (D147)
  | "battlement"
  | "spire"
  | "pyramid"
  | "obelisk"
  | "torch"
  | "crystal"
  | "mushroom"
  | "deadTree"
  | "cactus"
  | "dome"
  | "antenna"
  | "saucer"
  // D151: a bridge deck over the water at sea level, as high as a road; it counts as land, so it links islands
  | "bridge"
  // D161: the street, the harbour (boats and buoys float at sea level like a bridge) and winter
  | "bin"
  | "mailbox"
  | "trafficLight"
  | "roadSign"
  | "busStop"
  | "hydrant"
  | "cart"
  | "bicycle"
  | "boat"
  | "sailboat"
  | "buoy"
  | "anchor"
  | "barrel"
  | "snowman"
  | "xmasTree"
  | "gift"
  | "drift"
  | "iceSculpture"
  | "sled"
  | "car"
  | "taxi"
  | "van"
  // D165: an open iron girder cube (a tower's lattice) and a floodlight
  | "lattice"
  | "floodlight"
  // TG_013: a chimney stack (stands on a roof ridge or a flat roof; smoke comes later)
  | "chimney"
  // D167: twenty unique pieces, opened by learned letters
  | "fountain"
  | "windmill"
  | "balloon"
  | "ferrisWheel"
  | "beacon"
  | "chest"
  | "sphinx"
  | "dragonEgg"
  | "runeStone"
  | "bell"
  | "rocket"
  | "satellite"
  | "robot"
  | "teleporter"
  | "telescope"
  | "trophy"
  | "globe"
  | "crystalTree"
  | "meteorite"
  | "typewriter"
  // D172: achievement pieces
  | "quill"
  | "alphabetTree"
  | "stopwatch"
  | "raceFlag"
  | "bolt"
  | "comet"
  | "gem"
  | "laurel"
  | "books"
  | "owl"
  | "scroll"
  | "abcBlocks"
  // D191: rare pieces paid with album letters
  | "manhole"
  | "duck"
  | "scooter"
  | "inkwell"
  | "streetClock"
  | "phoneBooth"
  | "vending"
  | "hourglass"
  | "gramophone"
  | "goldenKey"
  | "magicLamp"
  | "piano"
  | "carousel"
  | "armillary"
  | "crown"
  | "goldenRing"
  // D196: a name board on two posts, standing on the ground next to a building; anybody signed in may write its short text once
  | "nameBoard"
  // D199: wall pieces for a room and a facade, furniture, lights, plants and street pieces
  | "wallRug"
  | "wallRifle"
  | "wallTv"
  | "mirror"
  | "wallGuitar"
  | "photoFrames"
  | "sconce"
  | "neonSign"
  | "dish"
  | "birdhouse"
  | "sofa"
  | "armchair"
  | "table"
  | "chair"
  | "bed"
  | "wardrobe"
  | "fireplace"
  | "floorLamp"
  | "houseplant"
  | "flowerBed"
  | "sunflowers"
  | "picnicTable"
  | "swing"
  | "slide"
  | "bollard"
  | "well"
  | "signpost"
  | "gardenLantern";

/** a procedural surface: pattern, base colour, accent colour */
export type Pattern =
  | "plain"
  | "noise"
  | "speckle"
  | "earth"
  | "grass"
  | "grassSide"
  | "dirt"
  | "sand"
  | "gravel"
  | "stone"
  | "layers"
  | "cobble"
  | "bricks"
  | "stoneBricks"
  | "planks"
  | "bark"
  | "rings"
  | "plaster"
  | "panel"
  | "tiles"
  | "paving"
  | "asphalt"
  | "line"
  | "zebra"
  | "rockfield"
  | "fabric"
  | "flame"
  | "roof"
  | "metal"
  | "marble"
  | "glass"
  | "window"
  | "door"
  | "leaves"
  | "snow"
  | "straw"
  | "checker"
  | "parquet"
  | "herring"
  | "halfTimber"
  | "bamboo"
  | "light"
  | "portal"
  | "painting"
  | "lava"
  | "hull"
  | "hieroglyph"
  | "crate"
  // D199: an ornamental carpet (a border, a field and a medallion)
  | "rug";

export interface Face {
  p: Pattern;
  c: string;
  a?: string;
}

export interface BlockType {
  /** stable id: never renamed or removed once placed (a type taken off sale keeps `sale: false`) */
  id: string;
  cat: BlockCategory;
  shape: BlockShape;
  /** build price in points (an integer); destroying someone else's block costs WORLD.destroyFactor × this, one's own 1/WORLD.ownDestroyDivisor of it (rounded up) */
  cost: number;
  /** may sit at y = 0 and carry blocks above it */
  terrain: boolean;
  /** 0/90/180/270° turns allowed */
  rotatable: boolean;
  /** the surfaces in the order the shape uses them (see apps/web/src/world/shapes.ts) */
  faces: Face[];
  /** A letter on a 5 by 5 grid, in half-cell units from bottom left. Outer contour, then holes. */
  glyph?: readonly (readonly number[])[];
  /** not in the palette: found by typing its secret word in the search (an Easter egg) */
  secret?: string;
  /** false: no longer offered, still drawn and destroyable */
  sale?: boolean;
  /** wall decor (D144): for a facade or for a room; the palette groups them so */
  place?: "outdoor" | "indoor";
  /** D163: a vehicle: the only thing that may stand on a roadway (it also stands on a pavement or a floor) */
  vehicle?: boolean;
  /** D162, D199: may rest on a floor tile (a pavement, a path, an indoor floor; not a roadway), drawn on its top */
  onFloor?: boolean;
  /** D199: the palette tab (display only) and its heading inside the tab */
  tab: PaletteTab;
  sub?: PaletteSub;
  /** D199: the theme mark on the card */
  theme?: BlockTheme;
  /** D167: a special piece: placed only by somebody who has opened this group (1..4) of letters (see unlockNeed); everybody sees it */
  unlock?: UnlockGroup;
  /** D172: an achievement piece: placed only by somebody who has earned this achievement (see ACHIEVEMENTS); everybody sees it */
  achievement?: Achievement;
  /** D191: a rare piece: every placement is paid with this many album letters (see letterPayment) and 1 point (buildPrice); `cost`
   * then only prices its removal */
  letters?: LetterPrice;
}

/**
 * D167: special pieces open in groups as a typist opens Key Builder letters: one group every 5 letters after the 6 everybody starts
 * with, and about 3 completed practice lessons per letter opened (so lowering the target speed alone opens nothing). Speed never gates
 * a block. Letters: the most opened in any layout; lessons: practice lessons of all layouts (the Test mode counts for neither).
 */
export type UnlockGroup = 1 | 2 | 3 | 4;
export const UNLOCK = { startLetters: 6, lettersPerGroup: 5, lessonsPerLetter: 3, groups: 4 } as const;
export interface UnlockProgress {
  letters: number;
  lessons: number;
  /** D172 (the achievements; missing = 0): the best speed and accuracy of one practice lesson, its longest run of correct characters,
   * the practice characters typed in all, and 1 once every letter of a layout is open */
  bestWpm?: number;
  bestAccuracy?: number;
  bestStreak?: number;
  chars?: number;
  alphabet?: number;
}
export const unlockNeed = (group: UnlockGroup): UnlockProgress => ({
  letters: UNLOCK.startLetters + UNLOCK.lettersPerGroup * group,
  lessons: UNLOCK.lessonsPerLetter * UNLOCK.lettersPerGroup * group,
});
/** the highest group open with this progress (0 = none) */
export function unlockedGroup(p: UnlockProgress): number {
  let g = 0;
  while (g < UNLOCK.groups) {
    const need = unlockNeed((g + 1) as UnlockGroup);
    if (p.letters < need.letters || p.lessons < need.lessons) break;
    g++;
  }
  return g;
}

/**
 * D172 (owner, 2026-12-14): achievement pieces, each opened by one achievement of practice (Key Builder lessons of any layout; the Test
 * mode counts for none, as in D167). An achievement only ever grows: a best of one lesson or a total.
 */
export type AchievementStat = "bestWpm" | "bestAccuracy" | "bestStreak" | "lessons" | "chars" | "alphabet";
export type Achievement = "speed30" | "speed50" | "speed70" | "speed100" | "flawless" | "streak300" | "lessons100" | "lessons1000" | "chars1m" | "alphabet";
export const ACHIEVEMENTS: Readonly<Record<Achievement, { stat: AchievementStat; need: number }>> = {
  speed30: { stat: "bestWpm", need: 30 },
  speed50: { stat: "bestWpm", need: 50 },
  speed70: { stat: "bestWpm", need: 70 },
  speed100: { stat: "bestWpm", need: 100 },
  flawless: { stat: "bestAccuracy", need: 100 },
  streak300: { stat: "bestStreak", need: 300 },
  lessons100: { stat: "lessons", need: 100 },
  lessons1000: { stat: "lessons", need: 1000 },
  chars1m: { stat: "chars", need: 1_000_000 },
  alphabet: { stat: "alphabet", need: 1 },
};
/** how far a person is with an achievement's measure */
export const achievementHave = (a: Achievement, p: UnlockProgress): number => {
  const stat = ACHIEVEMENTS[a].stat;
  return (stat === "lessons" ? p.lessons : p[stat]) ?? 0;
};
/** an accuracy of 100% may come out as 99.99999… after division */
export const achieved = (a: Achievement, p: UnlockProgress): boolean => achievementHave(a, p) >= ACHIEVEMENTS[a].need - 1e-6;
/** (a rare piece, D191, opens for everybody: its gate is the letters paid for each placement) */
export const isUnlocked = (t: BlockType, p: UnlockProgress): boolean =>
  t.achievement ? achieved(t.achievement, p) : !t.unlock || unlockedGroup(p) >= t.unlock;
/** D167/D172: one owner_state row (one layout) as the unlock check reads it */
export interface ProgressRow {
  lang: string;
  letters: number;
  lessons: number;
  bestWpm: number;
  bestAccuracy: number;
  bestStreak: number;
  chars: number;
}
/** the progress over all layouts: the most letters and the bests of any, the lessons and characters of all; the alphabet once one
 * layout has every letter of its language open */
export function unlockProgress(rows: readonly ProgressRow[]): UnlockProgress {
  const p: Required<UnlockProgress> = { letters: 0, lessons: 0, bestWpm: 0, bestAccuracy: 0, bestStreak: 0, chars: 0, alphabet: 0 };
  for (const r of rows) {
    p.letters = Math.max(p.letters, r.letters);
    p.lessons += r.lessons;
    p.bestWpm = Math.max(p.bestWpm, r.bestWpm);
    p.bestAccuracy = Math.max(p.bestAccuracy, r.bestAccuracy);
    p.bestStreak = Math.max(p.bestStreak, r.bestStreak);
    p.chars += r.chars;
    const order = (LETTER_ORDERS as Readonly<Record<string, string>>)[r.lang];
    if (order && r.letters >= [...order].length) p.alphabet = 1;
  }
  return p;
}
/** a piece that not everybody may place (a group of letters or an achievement), or one paid with album letters (D191): none of them
 * goes into a home plan or a community build */
export const isSpecial = (t: BlockType): boolean => !!t.unlock || !!t.achievement || !!t.letters;

const f = (p: Pattern, c: string, a?: string): Face => (a ? { p, c, a } : { p, c });
/** build prices (D127: a tenth of the spec's defaults, so one lesson of about 150 characters buys about ten blocks) */
const COST: Record<BlockCategory, number> = { terrain: 10, roads: 10, colors: 10, wood: 12, stone: 15, construction: 15, architecture: 15, decor: 15, nature: 20, letters: 25, fantasy: 20, space: 20, street: 15, harbor: 15, winter: 15, unique: 30, rare: 30, interior: 15 };

const list: BlockType[] = [];
// every block may be turned (D128): sides, grain, markings and decorations differ by direction
const add = (id: string, cat: BlockCategory, shape: BlockShape, faces: Face[], _rotatable = true): void => {
  list.push({ id, cat, shape, cost: COST[cat], terrain: cat === "terrain", rotatable: true, faces, tab: "terrain" });
};
/** a cube-like block: top, sides, bottom */
const box = (id: string, cat: BlockCategory, side: Face, top: Face = side, bottom: Face = side, shape: BlockShape = "cube", rotatable = false) => add(id, cat, shape, [top, side, bottom], rotatable);

// ---- terrain (20): the only foundation material ----
const DIRT = f("dirt", "#8a5a3b", "#6e4630");
box("grass", "terrain", f("grassSide", "#8a5a3b", "#62b544"), f("grass", "#62b544", "#4f9a38"), DIRT);
box("meadow", "terrain", f("grassSide", "#8a5a3b", "#86cc4c"), f("grass", "#86cc4c", "#f3dd55"), DIRT);
box("dry_grass", "terrain", f("grassSide", "#8a6a45", "#bdb35a"), f("grass", "#bdb35a", "#a39645"), DIRT);
box("savanna", "terrain", f("grassSide", "#9a6a40", "#cfb062"), f("grass", "#cfb062", "#b8944a"), DIRT);
box("tundra", "terrain", f("grassSide", "#77634f", "#93ad8c"), f("grass", "#93ad8c", "#c9d4c0"), DIRT);
box("moss", "terrain", f("grassSide", "#6e5640", "#4f8f3c"), f("leaves", "#4f8f3c", "#6fb04f"), DIRT);
box("podzol", "terrain", f("grassSide", "#6e4a32", "#7a5a2a"), f("speckle", "#7a5a2a", "#4f7a2f"), DIRT);
box("dirt", "terrain", DIRT);
box("coarse_dirt", "terrain", f("gravel", "#6e4a32", "#94735a"));
box("mud", "terrain", f("dirt", "#5b4434", "#47352a"));
box("peat", "terrain", f("dirt", "#3f3328", "#55463a"));
box("sand", "terrain", f("sand", "#f0d98c", "#dcc276"));
box("red_sand", "terrain", f("sand", "#d9894f", "#c47740"));
box("clay", "terrain", f("layers", "#b97a5a", "#a66a4c"));
box("gravel", "terrain", f("gravel", "#9a9590", "#7d7873"));
box("rocky_ground", "terrain", f("rockfield", "#8a8a82", "#73736c"));
box("volcanic_ash", "terrain", f("gravel", "#5a5a5e", "#46464a"));
box("snow", "terrain", f("grassSide", "#8a7a6a", "#f4f8fb"), f("snow", "#f4f8fb", "#dce8f2"), DIRT);
box("ice", "terrain", f("glass", "#a8d8f0", "#e8f6fd"));
box("hay", "terrain", f("straw", "#e2c25a", "#c9a840"), f("straw", "#ecd06a", "#c9a840"));
// another planet (D147)
box("moon_dust", "terrain", f("speckle", "#b9b8b2", "#8e8d88"));
box("alien_soil", "terrain", f("grassSide", "#4a3a5a", "#8a5fc9"), f("grass", "#8a5fc9", "#5fe0c9"), f("dirt", "#4a3a5a", "#3a2c48"));

// ---- stone (18) ----
box("stone", "stone", f("stone", "#9a9a96", "#86867f"));
box("granite", "stone", f("speckle", "#a88f86", "#6e5a55"));
box("pink_granite", "stone", f("speckle", "#c99a8f", "#8a5f58"));
box("marble", "stone", f("marble", "#ecebe6", "#b9bac4"));
box("black_marble", "stone", f("marble", "#2e2e33", "#8a8a99"));
box("slate", "stone", f("layers", "#5a6470", "#4a525c"));
box("basalt", "stone", f("stone", "#45474d", "#393b40"));
box("sandstone", "stone", f("layers", "#e3cf98", "#d1b97e"));
box("red_sandstone", "stone", f("layers", "#c9774a", "#b5663c"));
box("limestone", "stone", f("noise", "#ddd6c0", "#c9c1a8"));
box("travertine", "stone", f("layers", "#d8c8a8", "#c4b28e"));
box("diorite", "stone", f("speckle", "#d8d8d4", "#6f6f6c"));
box("andesite", "stone", f("speckle", "#8f9290", "#6f7270"));
box("cobblestone", "stone", f("cobble", "#8d8d88", "#6a6a65"));
box("mossy_cobble", "stone", f("cobble", "#8d8d88", "#5a8a3a"));
box("stone_bricks", "stone", f("stoneBricks", "#9e9e98", "#7c7c76"));
box("polished_stone", "stone", f("panel", "#b5b5b0", "#9a9a95"));
box("obsidian", "stone", f("marble", "#2a2238", "#5a4a78"));

// ---- wood (16) ----
const log = (id: string, bark: string, barkA: string, wood: string, ring: string) => box(id, "wood", f("bark", bark, barkA), f("rings", wood, ring), f("rings", wood, ring));
log("oak_log", "#6b4a2b", "#523820", "#c49a63", "#a07a48");
log("birch_log", "#e8e4da", "#3a3a3a", "#e0cc95", "#c4ae78");
log("pine_log", "#4a3423", "#3a2819", "#b5895a", "#946d44");
log("dark_log", "#3a2818", "#2a1c10", "#7a5535", "#5e4027");
box("oak_planks", "wood", f("planks", "#c49a63", "#a37a48"));
box("birch_planks", "wood", f("planks", "#e0cc95", "#c4ae78"));
box("pine_planks", "wood", f("planks", "#b5895a", "#946d44"));
box("dark_planks", "wood", f("planks", "#5e3f26", "#47301c"));
box("cherry_planks", "wood", f("planks", "#b8645a", "#9a4f47"));
box("teak_planks", "wood", f("planks", "#9a6a3a", "#7c542c"));
box("white_wood", "wood", f("planks", "#efeee8", "#d6d4cc"));
box("blue_wood", "wood", f("planks", "#4f7fb0", "#3f6a96"));
box("barn_red_wood", "wood", f("planks", "#a8403a", "#8a332e"));
box("parquet", "wood", f("parquet", "#b98a55", "#9a6f40"));
box("herringbone", "wood", f("herring", "#c9965e", "#a87a48"));
box("bamboo", "wood", f("bamboo", "#c8c26a", "#9a9a4a"));

// ---- construction (24) ----
box("red_brick", "construction", f("bricks", "#c8654f", "#e5d6c3"));
box("yellow_brick", "construction", f("bricks", "#e0c070", "#f4ecd8"));
box("brown_brick", "construction", f("bricks", "#8a5a40", "#d8c8b0"));
box("white_brick", "construction", f("bricks", "#ecebe4", "#c9c9c2"));
box("dark_brick", "construction", f("bricks", "#4f4b4a", "#8f8b88"));
box("stone_masonry", "construction", f("stoneBricks", "#b0a590", "#8f846e"));
box("plaster_white", "construction", f("plaster", "#f4f1ea", "#e2ddd2"));
box("plaster_cream", "construction", f("plaster", "#efe2bf", "#ddcfa8"));
box("plaster_terracotta", "construction", f("plaster", "#d58a5e", "#c2774c"));
box("plaster_blue", "construction", f("plaster", "#a9c8e0", "#94b4cc"));
box("plaster_pink", "construction", f("plaster", "#efb9b0", "#dca59c"));
box("plaster_mint", "construction", f("plaster", "#bfe3cf", "#a8d0ba"));
box("concrete", "construction", f("noise", "#b8b8b4", "#a5a5a1"));
box("dark_concrete", "construction", f("noise", "#6c6e70", "#5c5e60"));
box("concrete_panel", "construction", f("panel", "#c4c4be", "#a8a8a2"));
box("adobe", "construction", f("plaster", "#d1a16e", "#b98a5a"));
box("half_timber", "construction", f("halfTimber", "#f1ead8", "#5b3a22"));
box("roof_tiles", "construction", f("roof", "#b8543a", "#8f3f2a"));
box("slate_tiles", "construction", f("roof", "#4f5862", "#3c434b"));
box("metal_sheet", "construction", f("metal", "#9fa7ad", "#868d93"));
box("copper", "construction", f("metal", "#c27a48", "#a3633a"));
box("verdigris", "construction", f("metal", "#6fb3a0", "#5a9a88"));
box("glass_block", "construction", f("glass", "#bfe6f2", "#ffffff"));
box("gold_block", "construction", f("metal", "#e6c14a", "#c9a33a"));
// D165: wrought iron (a dark, slightly warm grey), the material of an iron tower
box("iron_block", "construction", f("metal", "#6b625a", "#4f4842"));
// D165: an open girder: posts, rails and crossed braces of the same iron, so a tower built of it is see-through
const IRON_FACE = f("metal", "#6b625a", "#4f4842");
box("iron_lattice", "construction", IRON_FACE, IRON_FACE, IRON_FACE, "lattice");

// ---- colours (20) ----
for (const [id, c] of [
  ["white", "#f6f6f2"], ["light_grey", "#c9cbcf"], ["grey", "#8a8f96"], ["black", "#2b2d31"], ["red", "#e0473c"], ["orange", "#f28a30"], ["yellow", "#f7cf3b"],
  ["lime", "#9ad13f"], ["green", "#3fae5a"], ["teal", "#2a9d8f"], ["cyan", "#3cc3d8"], ["sky", "#6cb8f0"], ["blue", "#3b6fd6"], ["navy", "#2a3f7a"],
  ["purple", "#8a55c9"], ["magenta", "#d14fa8"], ["pink", "#f29bb8"], ["brown", "#8b5a3c"], ["mint", "#a8e6cf"], ["peach", "#ffc8a2"],
] as const) box(`color_${id}`, "colors", f("plain", c));

// ---- roads & floors (21): thin surfaces laid on the ground (y >= 1) ----
const ASPHALT = f("asphalt", "#3d4045", "#4a4d52");
const floor = (id: string, top: Face, side: Face = top, rotatable = false, shape: BlockShape = "floor") => box(id, "roads", side, top, side, shape, rotatable);
floor("asphalt", ASPHALT);
floor("asphalt_line", f("line", "#3d4045", "#f2f2f2"), ASPHALT, true);
floor("asphalt_yellow_line", f("line", "#3d4045", "#f2c230"), ASPHALT, true);
floor("crosswalk", f("zebra", "#3d4045", "#f2f2f2"), ASPHALT, true);
floor("bike_lane", f("asphalt", "#5f8a5f", "#6f9a6f"));
floor("sidewalk", f("tiles", "#c9c6bd", "#aeaba2"));
floor("paving_grey", f("paving", "#a5a29b", "#8a8780"));
floor("paving_red", f("paving", "#b86a55", "#9a5544"));
floor("garden_path", f("paving", "#d8c9a0", "#bfae84"));
floor("cobble_pavers", f("cobble", "#8a847a", "#6f6a61"));
floor("brick_path", f("herring", "#b8654a", "#9a523a"), f("herring", "#b8654a", "#9a523a"), true);
floor("gravel_path", f("gravel", "#b8b0a0", "#9a9282"));
floor("marble_tiles", f("tiles", "#eeeeea", "#c9c9c9"));
floor("checker_floor", f("checker", "#f0f0f0", "#2b2d31"));
floor("terracotta_floor", f("tiles", "#c9714a", "#a85c3a"));
// indoor floors laid inside a home (its ground storey has a floor since recipe v3)
floor("oak_parquet", f("parquet", "#c9955c", "#a7773f"));
floor("walnut_parquet", f("herring", "#7a4e34", "#5a3824"), f("herring", "#7a4e34", "#5a3824"), true);
floor("floorboards", f("planks", "#d6b07a", "#b8915a"), f("planks", "#d6b07a", "#b8915a"), true);
floor("tatami", f("fabric", "#cdc98e", "#bdb877"), f("fabric", "#cdc98e", "#bdb877"), true);
floor("slate_floor", f("tiles", "#5f666e", "#474d54"));
floor("curb", f("panel", "#b5b5b0", "#9a9a95"), f("panel", "#b5b5b0", "#9a9a95"), false, "slab");

// ---- architecture (24) ----
const arch = (id: string, shape: BlockShape, faces: Face[], rotatable = true) => add(id, "architecture", shape, faces, rotatable);
const STONE_B = f("stoneBricks", "#a5a5a0", "#86867f");
const OAK = f("planks", "#c49a63", "#a37a48");
const BRICK = f("bricks", "#c8654f", "#e5d6c3");
arch("stairs_stone", "stairs", [STONE_B, STONE_B, STONE_B]);
arch("stairs_wood", "stairs", [OAK, OAK, OAK]);
arch("stairs_brick", "stairs", [BRICK, BRICK, BRICK]);
arch("slab_stone", "slab", [f("panel", "#b5b5b0", "#9a9a95"), f("panel", "#b5b5b0", "#9a9a95"), f("panel", "#b5b5b0", "#9a9a95")], false);
arch("slab_wood", "slab", [OAK, OAK, OAK], false);
arch("slab_concrete", "slab", [f("noise", "#b8b8b4", "#a5a5a1"), f("noise", "#b8b8b4", "#a5a5a1"), f("noise", "#b8b8b4", "#a5a5a1")], false);
// D168: a thin striped sheet of linen, as the velarium drawn over an amphitheatre's seats
arch("canvas", "slab", [f("fabric", "#f1e8d0", "#d9c69a"), f("fabric", "#f1e8d0", "#d9c69a"), f("plain", "#e6dcc0")], false);
const roof = (id: string, c: string, a: string, p: Pattern = "roof") => arch(id, "roof", [f(p, c, a), f("planks", "#a37a48", "#8a6238")]);
roof("roof_red", "#b8543a", "#8f3f2a");
roof("roof_slate", "#4f5862", "#3c434b");
roof("roof_green", "#5f9a6a", "#4a8055");
roof("roof_blue", "#3f6aa0", "#2f5486");
roof("roof_thatch", "#c9a656", "#a8873e", "straw");
arch("window_white", "cube", [f("plaster", "#f4f1ea", "#e2ddd2"), f("window", "#f4f4f0", "#8fcbe6"), f("plaster", "#f4f1ea", "#e2ddd2")], false);
arch("window_wood", "cube", [OAK, f("window", "#8a5a3b", "#8fcbe6"), OAK], false);
arch("window_shutters", "cube", [f("plaster", "#efe2bf", "#ddcfa8"), f("window", "#3f7a5a", "#8fcbe6"), f("plaster", "#efe2bf", "#ddcfa8")], false);
arch("glass_pane", "panel", [f("glass", "#bfe6f2", "#ffffff"), f("plain", "#e8e8e4")]);
// D199: each door has a mat (2) in its own colours that covers the ground of the doorway
arch("door_wood", "door", [f("door", "#8a5a3b", "#d8b048"), f("plain", "#6e4630"), f("fabric", "#8a6a45", "#a07a4f")]);
arch("door_red", "door", [f("door", "#b8403a", "#e8c24a"), f("plain", "#8f332e"), f("fabric", "#8f332e", "#a8443a")]);
arch("door_glass", "door", [f("window", "#3a3d42", "#9fd3ea"), f("plain", "#3a3d42"), f("tiles", "#a5a8ad", "#868a90")]);
arch("column_white", "column", [f("marble", "#f1eee6", "#d2cfc6")], false);
arch("column_stone", "column", [f("stone", "#a5a5a0", "#8a8a85")], false);
arch("arch_stone", "arch", [STONE_B]);
arch("arch_brick", "arch", [BRICK]);
arch("fence_wood", "fence", [f("planks", "#a8794a", "#8a6238")]);
arch("fence_iron", "fence", [f("metal", "#3a3d42", "#2a2d31")]);
// D165: a floodlight: a lamp head (a glowing lens) tilted up on a post; turned like any block, so it can be aimed; it stands on any block
// TG_013: chimney stacks; a narrow shaft with a wider cap, for the roofs of homes (nothing stands on one)
// 2026-12-19: the smoke rising from a chimney (sky.ts)
const SMOKE = f("plain", "#e6e6e2");
arch("chimney_brick", "chimney", [f("bricks", "#b5573f", "#d8c8b0"), f("stoneBricks", "#8a8a85", "#6e6e69"), SMOKE], false);
arch("chimney_stone", "chimney", [f("stoneBricks", "#a5a5a0", "#86867f"), f("stoneBricks", "#8a8a85", "#6e6e69"), SMOKE], false);
arch("chimney_dark", "chimney", [f("bricks", "#4f4b4a", "#8f8b88"), f("stoneBricks", "#5c5c5c", "#444444"), SMOKE], false);
arch("floodlight", "floodlight", [f("metal", "#3a3d42", "#2a2d31"), f("light", "#fffbe0", "#ffe9a0")]);
// D151: bridges (deck on top, beams, posts and rails): built at sea level like land, nothing stands on them
arch("bridge_wood", "bridge", [f("planks", "#b5895a", "#946d44"), f("planks", "#6e4a32", "#5a3a26")]);
arch("bridge_stone", "bridge", [f("paving", "#a5a29b", "#8a8780"), f("stoneBricks", "#9e9e98", "#7c7c76")]);
// 2026-12-21: footbridges, the same kind as the bridges (sea level, nothing on top), narrower, with a low rail: for the sides of a road bridge,
// joined to a pavement; the people of the street walk over them (walkers.ts). Their shapes are drawn from the id (shapes.ts)
arch("footbridge_wood", "bridge", [f("planks", "#b5895a", "#946d44"), f("planks", "#6e4a32", "#5a3a26")]);
arch("footbridge_stone", "bridge", [f("paving", "#a5a29b", "#8a8780"), f("stoneBricks", "#9e9e98", "#7c7c76")]);

// ---- wall decor (26, D143): pieces hung on a wall; each fills the cell in front of the wall it hangs on ----
const dec = (id: string, shape: BlockShape, faces: Face[], place: "outdoor" | "indoor") => {
  add(id, "decor", shape, faces);
  list[list.length - 1]!.place = place;
};
const IRON = f("metal", "#3a3d42", "#2a2d31");
const BRASS = f("metal", "#c9a043", "#a8842f");
// for the facade
dec("wall_lantern", "wallLamp", [IRON, f("light", "#fff1b8", "#ffd86a")], "outdoor");
dec("wall_lantern_brass", "wallLamp", [BRASS, f("light", "#fff1b8", "#ffd86a")], "outdoor");
dec("planter_red", "planter", [f("plaster", "#c9714a", "#a85c3a"), f("leaves", "#3f9a3f", "#5fb85a"), f("plain", "#e8453c")], "outdoor");
dec("planter_yellow", "planter", [f("planks", "#a8794a", "#8a6238"), f("leaves", "#3f9a3f", "#5fb85a"), f("plain", "#f7d03b")], "outdoor");
dec("ivy", "ivy", [f("leaves", "#2f8a3a", "#4caa4c")], "outdoor");
dec("awning_red", "awning", [f("fabric", "#f4f1ea", "#d2453a"), IRON], "outdoor");
dec("awning_green", "awning", [f("fabric", "#f4f1ea", "#3f8a55"), IRON], "outdoor");
dec("awning_blue", "awning", [f("fabric", "#f4f1ea", "#3b6fd6"), IRON], "outdoor");
dec("air_conditioner", "acUnit", [f("panel", "#e8e8e4", "#cfcfca"), f("metal", "#5a5e64", "#45484d")], "outdoor");
dec("shop_sign", "sign", [f("planks", "#b07a45", "#8f6238"), IRON], "outdoor");
dec("balcony_iron", "balcony", [f("panel", "#b5b5b0", "#9a9a95"), IRON], "outdoor");
dec("balcony_wood", "balcony", [f("planks", "#c49a63", "#a37a48"), f("planks", "#a8794a", "#8a6238")], "outdoor");
dec("cornice_white", "cornice", [f("marble", "#f1eee6", "#d2cfc6")], "outdoor");
dec("cornice_stone", "cornice", [f("stone", "#a5a5a0", "#8a8a85")], "outdoor");
dec("drainpipe", "drainpipe", [f("metal", "#8a9096", "#6f757b")], "outdoor");
dec("drainpipe_copper", "drainpipe", [f("metal", "#c27a48", "#a3633a")], "outdoor");
dec("shutters_green", "shutters", [f("planks", "#3f7a5a", "#2f6248")], "outdoor");
dec("shutters_blue", "shutters", [f("planks", "#4f7fb0", "#3f6a96")], "outdoor");
// for a room
dec("painting_landscape", "wallPainting", [f("planks", "#5e3f26", "#47301c"), f("painting", "#7cc4ec", "#5aa046")], "indoor");
dec("painting_sunset", "wallPainting", [BRASS, f("painting", "#f2a65a", "#6a4a7e")], "indoor");
dec("wall_clock", "clock", [f("plain", "#f6f4ee"), IRON], "indoor");
dec("banner_red", "banner", [f("plain", "#c23a35"), BRASS], "indoor");
dec("banner_blue", "banner", [f("plain", "#2f5aa8"), BRASS], "indoor");
dec("banner_green", "banner", [f("plain", "#2f7a4a"), BRASS], "indoor");
dec("string_lights", "garland", [f("plain", "#2b2d31"), f("light", "#fff1b8", "#ffb84a")], "indoor");
dec("bookshelf", "shelf", [f("planks", "#8a5a3b", "#6e4630"), f("plain", "#b8403a"), f("plain", "#2f5aa8")], "indoor");
// D199: more for a room (a carpet on the wall, a hunting rifle hung aslant, a television, a mirror, a guitar, family photos, a sconce)
dec("wall_rug", "wallRug", [f("rug", "#9a2a2a", "#e8c070"), f("plain", "#efe2c4")], "indoor");
dec("wall_rifle", "wallRifle", [f("planks", "#7a4a2a", "#5e3820"), f("metal", "#4a4f56", "#363a40"), BRASS], "indoor");
dec("wall_tv", "wallTv", [f("plain", "#2b2d31"), f("light", "#6fb8e8", "#2a4f8a")], "indoor");
dec("wall_mirror", "mirror", [BRASS, f("glass", "#d8eef6", "#ffffff")], "indoor");
dec("wall_guitar", "wallGuitar", [f("planks", "#c47a3a", "#a3602a"), f("planks", "#3a2a20", "#2a1e16"), f("metal", "#d8d8d0", "#b8b8b0")], "indoor");
dec("photo_frames", "photoFrames", [f("plain", "#2b2d31"), f("painting", "#f2c08a", "#6a8ab8"), f("plain", "#f4f1ea")], "indoor");
dec("wall_sconce", "sconce", [BRASS, f("light", "#fff1d0", "#ffd890")], "indoor");
// D199: and for a facade (a neon sign, a satellite dish, a birdhouse)
dec("neon_sign", "neonSign", [f("plain", "#2b2d31"), f("light", "#ff8ad0", "#ff3aa8"), f("light", "#9af4ff", "#3ad8ff")], "outdoor");
dec("satellite_dish", "dish", [f("metal", "#e8e8e4", "#cfcfca"), f("metal", "#5a5e64", "#45484d")], "outdoor");
dec("birdhouse", "birdhouse", [f("planks", "#c49a63", "#a37a48"), f("roof", "#b8543a", "#8f3f2a"), f("plain", "#2b2d31")], "outdoor");

// ---- D199: furniture and things for a room: they stand on an indoor floor, on the ground or on a block ----
const inn = (id: string, shape: BlockShape, faces: Face[]) => add(id, "interior", shape, faces);
const WOOD_LEGS = f("planks", "#6e4630", "#5a3a26");
inn("sofa", "sofa", [f("fabric", "#5a7a9a", "#4a6a8a"), WOOD_LEGS]);
inn("armchair", "armchair", [f("fabric", "#a85a3a", "#944a2e"), WOOD_LEGS]);
inn("dining_table", "table", [f("planks", "#b8854f", "#9a6c3c"), WOOD_LEGS]);
inn("chair", "chair", [f("planks", "#b8854f", "#9a6c3c"), f("fabric", "#c9a06a", "#b08a58")]);
inn("bed", "bed", [f("planks", "#8a5a3b", "#6e4630"), f("fabric", "#e8eef4", "#cdd8e2"), f("fabric", "#c23a35", "#a8302c")]);
inn("wardrobe", "wardrobe", [f("planks", "#9a6c42", "#7e5634"), BRASS]);
inn("fireplace", "fireplace", [f("bricks", "#b8654a", "#d8cfc0"), f("plain", "#2b2522"), f("flame", "#ffb84a", "#ff6a2a")]);
inn("floor_lamp", "floorLamp", [f("metal", "#3a3d42", "#2a2d31"), f("light", "#fff1d0", "#f2d8a0")]);
inn("houseplant", "houseplant", [f("plaster", "#e8e4da", "#cfcabd"), f("leaves", "#2f8a3a", "#4caa4c")]);

// ---- nature & decoration (12) ----
const nat = (id: string, shape: BlockShape, faces: Face[], rotatable = false) => add(id, "nature", shape, faces, rotatable);
nat("oak_tree", "treeOak", [f("bark", "#6b4a2b", "#523820"), f("leaves", "#4caa3f", "#6cc552")]);
nat("cherry_tree", "treeOak", [f("bark", "#5a3a2a", "#45291c"), f("leaves", "#f4a9c4", "#fbd0df")]);
nat("pine_tree", "treePine", [f("bark", "#4a3423", "#3a2819"), f("leaves", "#2f7a4a", "#3f9a5a")]);
nat("birch_tree", "treeBirch", [f("bark", "#e8e4da", "#3a3a3a"), f("leaves", "#8fcf4a", "#b2e06a")]);
nat("palm_tree", "treePalm", [f("bark", "#a8835a", "#8a6a45"), f("leaves", "#3faa4a", "#5fc45f")]);
nat("bush", "bush", [f("leaves", "#3f9a3f", "#5fb85a")]);
nat("hedge", "cube", [f("leaves", "#2f8a3a", "#4caa4c"), f("leaves", "#2f8a3a", "#4caa4c"), f("leaves", "#2f8a3a", "#4caa4c")]);
nat("flowers_red", "flowers", [f("plain", "#3f9a3f"), f("plain", "#e8453c")]);
nat("flowers_yellow", "flowers", [f("plain", "#3f9a3f"), f("plain", "#f7d03b")]);
nat("boulder", "boulder", [f("stone", "#9a9a96", "#7a7a76")]);
nat("street_lamp", "lamp", [f("metal", "#3a3d42", "#2a2d31"), f("light", "#fff1b8", "#ffd86a")]);
nat("bench", "bench", [f("planks", "#b07a45", "#8f6238"), f("metal", "#3a3d42", "#2a2d31")], true);
nat("cactus", "cactus", [f("bamboo", "#4f9a4a", "#3a7a38"), f("plain", "#f29bb8")]);
nat("dead_tree", "deadTree", [f("bark", "#5a4a3e", "#463a30")]);
// D199
nat("flower_bed", "flowerBed", [f("planks", "#8a5a3b", "#6e4630"), f("leaves", "#3f9a3f", "#5fb85a"), f("plain", "#d14fa8")]);
nat("sunflowers", "sunflowers", [f("leaves", "#4f8f3c", "#6fb04f"), f("plain", "#f7cf3b"), f("plain", "#5a3a20")]);

// ---- fantasy & ancient worlds (D147): castles, pyramids, volcanoes, magic ----
const fan = (id: string, shape: BlockShape, faces: Face[]) => add(id, "fantasy", shape, faces);
const fanBox = (id: string, side: Face, top: Face = side) => box(id, "fantasy", side, top, side);
const CASTLE = f("stoneBricks", "#8f8c86", "#6c6a65");
const DARK_CASTLE = f("stoneBricks", "#55555c", "#3e3e44");
const SANDSTONE = f("layers", "#e3cf98", "#d1b97e");
const GOLD = f("metal", "#e6c14a", "#c9a33a");
fanBox("castle_wall", CASTLE);
fanBox("castle_wall_dark", DARK_CASTLE);
fanBox("castle_wall_mossy", f("stoneBricks", "#8f8c86", "#5a8a3a"));
fan("battlement", "battlement", [CASTLE]);
fan("battlement_dark", "battlement", [DARK_CASTLE]);
fan("spire_red", "spire", [f("noise", "#b8543a", "#8f3f2a"), CASTLE]);
fan("spire_blue", "spire", [f("noise", "#3f6aa0", "#2f5486"), CASTLE]);
fan("spire_slate", "spire", [f("noise", "#4f5862", "#3c434b"), DARK_CASTLE]);
fan("torch", "torch", [f("bark", "#6b4a2b", "#523820"), f("flame", "#fff297", "#ff5516"), IRON]);
fanBox("hieroglyphs", f("hieroglyph", "#e3cf98", "#8a6a3a"), SANDSTONE);
fan("stairs_sandstone", "stairs", [SANDSTONE, SANDSTONE, SANDSTONE]);
fan("pyramid_sandstone", "pyramid", [SANDSTONE]);
fan("pyramid_gold", "pyramid", [GOLD]);
fan("obelisk", "obelisk", [SANDSTONE, GOLD]);
fan("dome_gold", "dome", [GOLD, f("marble", "#f1eee6", "#d2cfc6")]);
fan("dome_marble", "dome", [f("marble", "#f1eee6", "#d2cfc6"), f("marble", "#f1eee6", "#d2cfc6")]);
fanBox("lava", f("lava", "#ff7a1a", "#ffd36a"));
fanBox("magma_rock", f("lava", "#3a2e2e", "#ff5a1a"));
fan("crystal_purple", "crystal", [f("light", "#c08aff", "#6a2fc9"), f("stone", "#55555c", "#3e3e44")]);
fan("crystal_blue", "crystal", [f("light", "#8ae0ff", "#2f7ac9"), f("stone", "#55555c", "#3e3e44")]);
fan("crystal_green", "crystal", [f("light", "#9affb0", "#2fa85a"), f("stone", "#55555c", "#3e3e44")]);
fan("mushroom_red", "mushroom", [f("plain", "#efe6d2"), f("speckle", "#d2453a", "#f6f4ee")]);
fan("mushroom_brown", "mushroom", [f("plain", "#efe6d2"), f("noise", "#9a6a45", "#7c542c")]);
fan("magic_portal", "panel", [f("portal", "#e08aff", "#4a2fa8"), f("stoneBricks", "#55555c", "#3e3e44")]);

// ---- space & alien worlds (D147): stations, ships, other planets ----
const spa = (id: string, shape: BlockShape, faces: Face[]) => add(id, "space", shape, faces);
const spaBox = (id: string, side: Face, top: Face = side) => box(id, "space", side, top, side);
const HULL = f("hull", "#d8dde3", "#9aa4ae");
const DARK_HULL = f("hull", "#3a4048", "#5fe0f0");
spaBox("hull_white", HULL);
spaBox("hull_dark", DARK_HULL);
spaBox("hull_alien", f("hull", "#5a8a6a", "#b8ff6a"));
spaBox("neon_cyan", f("light", "#8af4ff", "#1ab8d8"));
spaBox("neon_magenta", f("light", "#ff9ae6", "#d81aa8"));
spaBox("neon_lime", f("light", "#d4ff8a", "#6ad81a"));
spa("glass_dome", "dome", [f("glass", "#bfe6f2", "#ffffff"), HULL]);
spa("hull_dome", "dome", [HULL, DARK_HULL]);
spa("saucer", "saucer", [f("metal", "#b8c0c8", "#8a939c"), f("light", "#8af4ff", "#1ab8d8")]);
spa("antenna", "antenna", [f("metal", "#b8c0c8", "#8a939c"), f("light", "#ff6a6a", "#d81a1a")]);
spa("energy_pillar", "column", [f("light", "#8af4ff", "#1a7ad8")]);
spa("solar_panel", "floor", [f("panel", "#2a4a8a", "#6a9ae0"), f("metal", "#8a939c", "#6a737c"), f("metal", "#8a939c", "#6a737c")]);
spa("alien_plant", "mushroom", [f("plain", "#5fe0c9"), f("light", "#c08aff", "#5fe0c9")]);

// ---- the street, the harbour and winter (20, D161) ----
const str = (id: string, shape: BlockShape, faces: Face[]) => add(id, "street", shape, faces);
const DARK_METAL = f("metal", "#3a3d42", "#2a2d31");
str("trash_bin", "bin", [f("metal", "#3f7a4a", "#2f6238"), f("metal", "#2f6238", "#24502d")]);
str("mailbox", "mailbox", [f("metal", "#c23a35", "#a3302c"), f("planks", "#8a5a3b", "#6e4630"), f("plain", "#f2d24a")]);
str("traffic_light", "trafficLight", [DARK_METAL, f("light", "#ff6a5a", "#e8322a"), f("light", "#ffd86a", "#f2a91a"), f("light", "#8affa0", "#2ac85a")]);
str("road_sign", "roadSign", [f("plain", "#d2453a"), f("metal", "#9aa0a6", "#7c8288"), f("plain", "#f4f4f0")]);
// D196: a name board (a light board (0) on two dark posts (1)); its text is written by the first account to sign it (world_sign_texts)
str("name_board", "nameBoard", [f("planks", "#dcbf8e", "#c9a873"), f("planks", "#6e4630", "#5a3a26")]);
// owner (2026-12-18): a name board costs 50 points
list[list.length - 1]!.cost = 50;
str("bus_stop", "busStop", [f("metal", "#5a8ac2", "#4a76a8"), f("glass", "#bfe6f2", "#ffffff"), f("metal", "#8a9096", "#6f757b")]);
str("fire_hydrant", "hydrant", [f("metal", "#d2453a", "#b03a30"), f("metal", "#e8e4da", "#cfcabd")]);
str("food_cart", "cart", [f("plaster", "#f2d24a", "#e0be3a"), DARK_METAL, f("fabric", "#f4f1ea", "#d2453a")]);
str("bicycle", "bicycle", [f("plain", "#2b2d31"), f("metal", "#3b6fd6", "#2f5ab0")]);
// D164: three cars (a body, glass, tyres and bumpers, lights; a taxi sign, a van stripe)
const GLASS = f("glass", "#bfe6f2", "#ffffff");
const TYRES = f("plain", "#2b2d31");
const LIGHTS = f("light", "#fff1b8", "#ffd86a");
str("car", "car", [f("plain", "#c23a35"), GLASS, TYRES, LIGHTS]);
str("taxi", "taxi", [f("plain", "#f2c230"), GLASS, TYRES, LIGHTS, f("light", "#fff6d0", "#f2c230")]);
str("van", "van", [f("plain", "#f4f4f0"), GLASS, TYRES, LIGHTS, f("plain", "#3b6fd6")]);
// D199: a park and a yard (a picnic table, a swing, a slide, a bollard, a well, a signpost, a garden lantern)
str("picnic_table", "picnicTable", [f("planks", "#b07a45", "#8f6238")]);
str("swing", "swing", [f("metal", "#3b6fd6", "#2f5ab0"), f("planks", "#c49a63", "#a37a48")]);
str("slide", "slide", [f("metal", "#f2c230", "#d8a820"), f("metal", "#d2453a", "#b03a30")]);
str("bollard", "bollard", [DARK_METAL, f("light", "#fff1b8", "#ffd86a")]);
str("water_well", "well", [f("stone", "#9a9a96", "#7a7a76"), f("planks", "#8a5a3b", "#6e4630"), f("roof", "#b8543a", "#8f3f2a")]);
str("signpost", "signpost", [f("planks", "#8a5a3b", "#6e4630"), f("planks", "#dcbf8e", "#c9a873")]);
str("garden_lantern", "gardenLantern", [DARK_METAL, f("light", "#fff1b8", "#ffd86a")]);
const har = (id: string, shape: BlockShape, faces: Face[]) => add(id, "harbor", shape, faces);
har("rowboat", "boat", [f("planks", "#b5895a", "#946d44"), f("planks", "#6e4a32", "#5a3a26")]);
har("sailboat", "sailboat", [f("planks", "#f4f4f0", "#2f5aa8"), f("planks", "#8a5a3b", "#6e4630"), f("plain", "#fbf7ea")]);
har("buoy", "buoy", [f("plain", "#d2453a"), f("plain", "#f4f4f0"), f("light", "#fff1b8", "#ffd86a")]);
har("anchor", "anchor", [f("metal", "#4a4f56", "#363a40")]);
har("barrel", "barrel", [f("planks", "#a8794a", "#8a6238"), DARK_METAL]);
box("wooden_crate", "harbor", f("crate", "#c9a06a", "#8a5c34"));
const win = (id: string, shape: BlockShape, faces: Face[]) => add(id, "winter", shape, faces);
const SNOW = f("snow", "#f4f8fb", "#dce8f2");
win("snowman", "snowman", [SNOW, f("plain", "#f08a2a"), f("plain", "#2b2d31")]);
win("christmas_tree", "xmasTree", [f("leaves", "#2f7a4a", "#3f9a5a"), f("bark", "#5a3a2a", "#45291c"), f("light", "#ff7a6a", "#e8322a"), f("light", "#fff1b8", "#ffd86a")]);
win("gift_box", "gift", [f("plain", "#d2453a"), f("metal", "#e6c14a", "#c9a33a")]);
win("snowdrift", "drift", [SNOW]);
win("ice_swan", "iceSculpture", [f("glass", "#cdeefa", "#ffffff"), SNOW]);
win("sled", "sled", [f("planks", "#c4743a", "#a3603a"), f("metal", "#8a9096", "#6f757b")]);

// ---- unique pieces (20, D167): one of a kind, opened by learned letters (UNLOCK_GROUPS below) ----
const uni = (id: string, shape: BlockShape, faces: Face[]) => add(id, "unique", shape, faces);
const BRONZE = f("metal", "#b8803a", "#8f5f28");
const WATER = f("glass", "#6cc4ec", "#d8f4ff");
// group 1: the town and the harbour
uni("fountain", "fountain", [f("marble", "#e8e4da", "#c4bfb2"), WATER]);
uni("windmill", "windmill", [f("plaster", "#f1ead8", "#ddd2b8"), f("roof", "#8f3f2a", "#6e2f1f"), f("planks", "#f4f1ea", "#c9c2b0")]);
uni("hot_air_balloon", "balloon", [f("fabric", "#e8453c", "#f7cf3b"), f("straw", "#c9a656", "#a8873e"), f("metal", "#5a4a3a", "#45392c")]);
uni("ferris_wheel", "ferrisWheel", [f("metal", "#f4f4f0", "#cfcfca"), f("plain", "#3b6fd6"), f("metal", "#8a9096", "#6f757b")]);
uni("lighthouse_lamp", "beacon", [f("metal", "#c23a35", "#a3302c"), f("light", "#fffbe0", "#ffe9a0"), f("metal", "#2b2d31", "#1f2125")]);
// group 2: legends and treasures
uni("treasure_chest", "chest", [f("planks", "#8a5a3b", "#6e4630"), f("metal", "#e6c14a", "#c9a33a"), f("light", "#ffe27a", "#f2b61a")]);
uni("sphinx", "sphinx", [f("layers", "#e3cf98", "#d1b97e"), f("plain", "#3b6fd6")]);
uni("dragon_egg", "dragonEgg", [f("speckle", "#6a2fc9", "#c08aff"), f("straw", "#a8873e", "#7c6430"), f("light", "#ff9a3a", "#ff5a1a")]);
uni("rune_stone", "runeStone", [f("stone", "#6c6e70", "#55575a"), f("light", "#8af4ff", "#1ab8d8")]);
uni("great_bell", "bell", [BRONZE, f("bark", "#5e3f26", "#47301c")]);
// group 3: space and machines
uni("rocket", "rocket", [f("hull", "#eef0f2", "#b8c0c8"), f("plain", "#d2453a"), f("light", "#ffd36a", "#ff7a1a")]);
uni("satellite", "satellite", [f("metal", "#e6c14a", "#c9a33a"), f("panel", "#2a4a8a", "#6a9ae0"), f("metal", "#b8c0c8", "#8a939c")]);
uni("robot", "robot", [f("metal", "#9fa7ad", "#868d93"), f("light", "#8af4ff", "#1ab8d8"), f("metal", "#4a4f56", "#363a40")]);
uni("teleporter", "teleporter", [f("hull", "#3a4048", "#5fe0f0"), f("light", "#9affb0", "#2fa85a")]);
uni("telescope", "telescope", [BRONZE, f("metal", "#2b2d31", "#1f2125"), f("glass", "#bfe6f2", "#ffffff")]);
// group 4: rare wonders
uni("golden_trophy", "trophy", [f("metal", "#f2cf4a", "#c9a33a"), f("marble", "#2e2e33", "#8a8a99")]);
uni("globe", "globe", [f("earth", "#3b7fd6", "#7fba55"), BRONZE]);
uni("crystal_tree", "crystalTree", [f("bark", "#3a2e48", "#2a2036"), f("light", "#c8a0ff", "#7ae0ff")]);
uni("meteorite", "meteorite", [f("stone", "#3a3438", "#2a2428"), f("lava", "#ff7a1a", "#ffd36a")]);
uni("typewriter", "typewriter", [f("metal", "#2b2d31", "#45484d"), f("plain", "#efe6d2"), f("plain", "#f8f8f4")]);
// D172: achievement pieces (new); four more come from the groups above (see ACHIEVEMENT_PIECES)
uni("keyboard_bronze", "keyboard", [f("marble", "#4a3a2e", "#6e5642"), BRONZE, f("metal", "#d8a25a", "#a8743a")]);
uni("keyboard_silver", "keyboard", [f("marble", "#3a3e46", "#5a606a"), f("metal", "#d4d8de", "#a8aeb6"), f("metal", "#f4f6f8", "#c4c8ce")]);
uni("keyboard_gold", "keyboard", [f("marble", "#2e2e33", "#8a8a99"), f("metal", "#f2cf4a", "#c9a33a"), f("metal", "#fff0a8", "#e6c14a")]);
uni("keyboard_crystal", "keyboard", [f("marble", "#2a2440", "#4a3f70"), f("light", "#bfe9ff", "#6ab8f0"), f("light", "#f0fbff", "#9ad8ff")]);
uni("crystal_quill", "quill", [f("marble", "#1e2a3a", "#3a4a66"), f("light", "#e0f4ff", "#8ad0ff"), f("metal", "#f2cf4a", "#c9a33a")]);
uni("alphabet_tree", "alphabetTree", [f("bark", "#7a5230", "#5e3e22"), f("leaves", "#4fa84a", "#7cc862"), f("plain", "#f6f1e4")]);
// D172 (owner, same day): a second piece for every achievement
uni("bronze_stopwatch", "stopwatch", [BRONZE, f("plain", "#f6f1e4"), f("metal", "#2b2d31", "#1f2125")]);
uni("race_flag", "raceFlag", [f("metal", "#d4d8de", "#a8aeb6"), f("checker", "#1e1e22", "#f4f4f0"), f("stone", "#6c6e70", "#55575a")]);
uni("golden_lightning", "bolt", [f("metal", "#f7d64a", "#d9a92a"), f("marble", "#2e2e33", "#8a8a99")]);
uni("comet", "comet", [f("stone", "#3a3438", "#2a2428"), f("light", "#d8f4ff", "#7ac8ff")]);
uni("flawless_diamond", "gem", [f("light", "#eafcff", "#9fe2ff"), f("fabric", "#8a1e3a", "#b8325a"), f("metal", "#f2cf4a", "#c9a33a")]);
uni("laurel_wreath", "laurel", [f("leaves", "#6f9a3a", "#c9b04a"), f("marble", "#f1ede4", "#c9c2b0"), f("fabric", "#c23a35", "#e8665a")]);
uni("book_stack", "books", [f("fabric", "#8a2e2e", "#a8443a"), f("plain", "#f4ecd8"), f("fabric", "#2e4a8a", "#44609e")]);
uni("wise_owl", "owl", [f("stone", "#9a8f80", "#7c7266"), f("light", "#ffd36a", "#ff9a1a"), f("metal", "#3a3d42", "#2a2d31")]);
uni("great_scroll", "scroll", [f("plain", "#efe2bf"), f("planks", "#8a5a3b", "#6e4630"), f("metal", "#3a3d42", "#2a2d31")]);
uni("abc_blocks", "abcBlocks", [f("plain", "#e8453c"), f("plain", "#3b6fd6"), f("plain", "#f7d03b")]);

// ---- D191: rare pieces (16), every placement paid with album letters (TG_014); four tiers, from a few days of practice to months ----
const rare = (id: string, shape: BlockShape, faces: Face[]) => add(id, "rare", shape, faces);
const RARE_GOLD = f("metal", "#f2cf4a", "#c9a33a");
const INK = f("plain", "#2b2d31");
rare("manhole_cover", "manhole", [f("metal", "#5a5f66", "#41454b"), f("asphalt", "#4a4d52", "#5c6066")]);
rare("rubber_duck", "duck", [f("plain", "#f7d03b"), f("plain", "#f08a2a"), INK]);
rare("kick_scooter", "scooter", [f("metal", "#3b9ad6", "#2f7ab0"), INK, f("plain", "#d2453a")]);
rare("inkwell", "inkwell", [f("glass", "#2a3550", "#6a7ab0"), f("plain", "#f6f1e4"), RARE_GOLD]);
rare("street_clock", "streetClock", [f("metal", "#2f5a3a", "#24482e"), f("plain", "#f6f1e4"), INK, RARE_GOLD]);
rare("phone_booth", "phoneBooth", [f("metal", "#c23a35", "#a3302c"), f("glass", "#bfe6f2", "#ffffff"), f("light", "#fff6d0", "#f2c230"), INK]);
rare("vending_machine", "vending", [f("metal", "#3b6fd6", "#2f5ab0"), f("glass", "#d8f0fa", "#ffffff"), f("light", "#ffd36a", "#ff7a1a"), INK]);
rare("hourglass", "hourglass", [f("planks", "#8a5a3b", "#6e4630"), f("glass", "#d8f0fa", "#ffffff"), f("sand", "#e8cf8a", "#d1b46a")]);
rare("gramophone", "gramophone", [f("planks", "#7a4a2b", "#5e3820"), RARE_GOLD, INK]);
rare("golden_key", "goldenKey", [RARE_GOLD, f("marble", "#2e2e33", "#8a8a99"), f("fabric", "#8a1e3a", "#b8325a")]);
rare("magic_lamp", "magicLamp", [RARE_GOLD, f("fabric", "#5a2f8a", "#8a4ac2"), f("light", "#d8b8ff", "#8af4ff")]);
rare("grand_piano", "piano", [f("plain", "#1e1e22"), f("plain", "#f8f8f4"), RARE_GOLD]);
rare("carousel", "carousel", [f("fabric", "#d2453a", "#f4f1ea"), RARE_GOLD, f("plain", "#f6f1e4"), f("planks", "#3b6fd6", "#2f5ab0")]);
rare("armillary_sphere", "armillary", [f("metal", "#b8803a", "#8f5f28"), RARE_GOLD, f("marble", "#f1eee6", "#d2cfc6")]);
rare("royal_crown", "crown", [RARE_GOLD, f("light", "#ff7a8a", "#d81a3a"), f("fabric", "#3a2f8a", "#5a4ac2")]);
rare("golden_ring", "goldenRing", [RARE_GOLD, f("light", "#eafcff", "#9fe2ff"), f("stone", "#6c6e70", "#55575a")]);

// ---- letters (26): marble monuments of the letters we type, on a stone pedestal ----
// Pairs of x,y coordinates. Chamfered corners and continuous diagonals keep the
// block lettering legible when seen from above. Each stroke is about one cell wide.
const GLYPHS: Record<string, number[][]> = {
  A: [[0,0, 3,10, 7,10, 10,0, 7.5,0, 7,2, 3,2, 2.5,0], [3.5,4, 6.5,4, 5,8.5]],
  B: [[0,0, 0,10, 8,10, 10,8, 10,6, 9,5, 10,4, 10,2, 8,0],
      [2,6, 7,6, 8,7, 7,8, 2,8], [2,2, 7,2, 8,3, 7,4, 2,4]],
  C: [[10,0, 2,0, 0,2, 0,8, 2,10, 10,10, 10,8, 3,8, 2,7, 2,3, 3,2, 10,2]],
  D: [[0,0, 0,10, 7,10, 10,7, 10,3, 7,0], [2,2, 6,2, 8,4, 8,6, 6,8, 2,8]],
  E: [[0,0, 0,10, 10,10, 10,8, 2,8, 2,6, 8,6, 8,4, 2,4, 2,2, 10,2, 10,0]],
  F: [[0,0, 0,10, 10,10, 10,8, 2,8, 2,6, 8,6, 8,4, 2,4, 2,0]],
  G: [[10,0, 2,0, 0,2, 0,8, 2,10, 10,10, 10,8, 3,8, 2,7, 2,3, 3,2, 8,2, 8,4, 5,4, 5,6, 10,6]],
  H: [[0,0, 0,10, 2,10, 2,6, 8,6, 8,10, 10,10, 10,0, 8,0, 8,4, 2,4, 2,0]],
  I: [[1,0, 1,2, 4,2, 4,8, 1,8, 1,10, 9,10, 9,8, 6,8, 6,2, 9,2, 9,0]],
  J: [[0,4, 2,4, 2,3, 3,2, 6,2, 7,3, 7,8, 4,8, 4,10, 10,10, 10,8, 9,8, 9,2, 7,0, 2,0, 0,2]],
  K: [[0,0, 0,10, 2,10, 2,6, 3,6, 7,10, 10,10, 5,5, 10,0, 7,0, 3,4, 2,4, 2,0]],
  L: [[0,0, 0,10, 2,10, 2,2, 10,2, 10,0]],
  M: [[0,0, 0,10, 2,10, 5,6, 8,10, 10,10, 10,0, 8,0, 8,6.5, 5,2.5, 2,6.5, 2,0]],
  N: [[0,0, 0,10, 2,10, 8,3.5, 8,10, 10,10, 10,0, 8,0, 2,6.5, 2,0]],
  O: [[0,2, 0,8, 2,10, 8,10, 10,8, 10,2, 8,0, 2,0], [2,3, 3,2, 7,2, 8,3, 8,7, 7,8, 3,8, 2,7]],
  P: [[0,0, 0,10, 8,10, 10,8, 10,6, 8,4, 2,4, 2,0], [2,6, 7,6, 8,7, 7,8, 2,8]],
  Q: [[0,2, 0,8, 2,10, 8,10, 10,8, 10,2, 9,1, 10,0, 7.5,0, 7,0.5, 6.5,0, 2,0],
      [2,3, 3,2, 5,2, 3.5,3.5, 5,5, 7.5,2.5, 8,3, 8,7, 7,8, 3,8, 2,7]],
  R: [[0,0, 0,10, 8,10, 10,8, 10,6, 8,4, 6.5,4, 10,0, 7,0, 3.5,4, 2,4, 2,0], [2,6, 7,6, 8,7, 7,8, 2,8]],
  S: [[0,0, 0,2, 7.5,2, 8,2.5, 8,3.5, 7.5,4, 2,4, 0,6, 0,8, 2,10, 10,10, 10,8, 2.5,8, 2,7.5, 2,6.5, 2.5,6, 8,6, 10,4, 10,2, 8,0]],
  T: [[0,8, 0,10, 10,10, 10,8, 6,8, 6,0, 4,0, 4,8]],
  U: [[0,2, 0,10, 2,10, 2,3, 3,2, 7,2, 8,3, 8,10, 10,10, 10,2, 8,0, 2,0]],
  V: [[0,10, 2.5,10, 5,2.5, 7.5,10, 10,10, 6.5,0, 3.5,0]],
  W: [[0,10, 2,10, 2.5,3.5, 5,7.5, 7.5,3.5, 8,10, 10,10, 9,0, 7,0, 5,3.5, 3,0, 1,0]],
  X: [[0,0, 3.5,5, 0,10, 3,10, 5,6.75, 7,10, 10,10, 6.5,5, 10,0, 7,0, 5,3.25, 3,0]],
  Y: [[0,10, 2.5,10, 5,6, 7.5,10, 10,10, 6,4, 6,0, 4,0, 4,4]],
  Z: [[0,0, 0,2, 6.5,8, 0,8, 0,10, 10,10, 10,8, 3.5,2, 10,2, 10,0]],
};
for (const [ch, glyph] of Object.entries(GLYPHS)) {
  list.push({ id: `letter_${ch.toLowerCase()}`, cat: "letters", shape: "letter", cost: COST.letters, terrain: false, rotatable: true, tab: "letters", glyph,
    faces: [f("plain", "#324255"), f("marble", "#fffaf0", "#e4e0d7")] });
}


// ---- the Easter egg: a marble keyboard monument, shown when the search is exactly "TypeGuru" ----
list.push({ id: "keyboard_statue", cat: "letters", shape: "keyboard", cost: 100, terrain: false, rotatable: true, tab: "letters", secret: "typeguru", faces: [f("stoneBricks", "#9e9e98", "#7c7c76"), f("marble", "#f4f2ec", "#c9cad4"), f("marble", "#ffffff", "#d8d8e0")] });

// D148: the stones of a pyramid cost like land, so a whole pyramid is affordable (owner's request)
const PRICE_OVERRIDES: Record<string, number> = { sandstone: 10, hieroglyphs: 10, stairs_sandstone: 10, pyramid_sandstone: 10 };
for (const t of list) t.cost = PRICE_OVERRIDES[t.id] ?? t.cost;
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
const SEA_LEVEL = new Set<BlockShape>(["bridge", "boat", "sailboat", "buoy"]);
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

/** the points a placement costs (D191: a rare piece is paid with letters, plus 1 point: an action's price is always positive in D1) */
export const buildPrice = (t: BlockType): number => (t.letters ? 1 : t.cost);
/** `own`: the person who destroys is the one who built the block (a block of the starting island, or of a deleted account, is nobody's own) */
export const destroyPrice = (t: BlockType, own = false): number => (own ? Math.ceil(t.cost / WORLD.ownDestroyDivisor) : t.cost * WORLD.destroyFactor);

/** D151: a block next to a change as the person acting sees it: its id (= the time order of the builds) and whether that person built it */
export interface Neighbour {
  id: number;
  mine: boolean;
}
export type NeighbourAt = (x: number, y: number, z: number) => Neighbour | undefined;
const SIDES4 = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

/**
 * D151: what removing a block costs. One's own: half. Somebody else's block that was put onto one's own building later than it (on top of
 * one's block above the ground, wall decor on one's wall, or between two of one's blocks on the same level): the build price and no daily
 * limit, so a builder can clean up an unwanted addition. Any other block of somebody else (or of nobody): 3× and the daily limit.
 * The ground level (y = 0) is common land and never counts as anybody's building.
 */
export type RemovalKind = "own" | "restore" | "foreign";
export function removalKind(target: { id: number; x: number; y: number; z: number; type: string; rot: number }, mine: boolean, at: NeighbourAt): RemovalKind {
  if (mine) return "own";
  if (target.y < 1) return "foreign";
  const older = (n: Neighbour | undefined): boolean => !!n && n.mine && n.id < target.id;
  if (target.y >= 2 && older(at(target.x, target.y - 1, target.z))) return "restore";
  if (isWallDecor(target.type)) {
    const [dx, dz] = wallBehind(target.rot);
    if (older(at(target.x + dx, target.y, target.z + dz))) return "restore";
  }
  let sides = 0;
  for (const [dx, dz] of SIDES4) if (older(at(target.x + dx, target.y, target.z + dz))) sides++;
  return sides >= 2 ? "restore" : "foreign";
}
/** the multiplier of the build price a removal costs (own: half, rounded up) */
export const REMOVAL_FACTOR: Readonly<Record<RemovalKind, number>> = { own: 1 / WORLD.ownDestroyDivisor, restore: WORLD.restoreFactor, foreign: WORLD.destroyFactor };
export const removalPrice = (t: BlockType, kind: RemovalKind): number => (kind === "own" ? Math.ceil(t.cost / WORLD.ownDestroyDivisor) : t.cost * REMOVAL_FACTOR[kind]);

/**
 * D151: a block put onto somebody else's building costs WORLD.onForeignFactor times its price: on top of their block above the ground, or
 * wall decor hung on their wall. Building on the common land, next to anything, or onto one's own blocks costs the plain price.
 */
export function buildFactor(typeId: string, x: number, y: number, z: number, rot: number, at: NeighbourAt): number {
  if (y < 1) return 1;
  const foreign = (n: Neighbour | undefined): boolean => !!n && !n.mine;
  if (isWallDecor(typeId)) {
    const [dx, dz] = wallBehind(rot);
    return foreign(at(x + dx, y, z + dz)) ? WORLD.onForeignFactor : 1;
  }
  return y >= 2 && foreign(at(x, y - 1, z)) ? WORLD.onForeignFactor : 1;
}

/** floor division into chunk coordinates (correct for negative cells) */
export const chunkOf = (n: number): number => Math.floor(n / WORLD.chunk);
export const cellKey = (x: number, y: number, z: number): string => `${x},${y},${z}`;
export const chunkKey = (cx: number, cz: number): string => `${cx}:${cz}`;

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

/** thin shapes: nothing stands on them (it would hang in the air above their top) */
export const isFlat = (typeId: string | undefined): boolean => {
  const t = typeId ? byId.get(typeId) : undefined;
  return !!t && (t.shape === "floor" || t.shape === "slab" || t.shape === "bridge");
};
/** D162: the height of a floor-shaped block (a road, a pavement, a floor): what rests on it stands this high in the cell below */
export const FLOOR_HEIGHT = 0.125;
export const isFloorShape = (typeId: string | undefined): boolean => byId.get(typeId ?? "")?.shape === "floor";
/** D163: a roadway: a floor whose top is asphalt (roads, their markings, crossings, a bike lane) */
const ROADWAY = new Set<Pattern>(["asphalt", "line", "zebra"]);
export const isRoadway = (typeId: string | undefined): boolean => {
  const t = byId.get(typeId ?? "");
  return !!t && t.shape === "floor" && ROADWAY.has(t.faces[0]!.p);
};
/** D162, D163: may `typeId` rest on the floor-shaped `floorId`? Vehicles on any floor; street furniture on a pavement or a floor, not on a roadway */
export const restsOnFloor = (typeId: string | undefined, floorId: string | undefined): boolean => {
  const t = byId.get(typeId ?? "");
  if (!t || !isFloorShape(floorId)) return false;
  return !!t.vehicle || t.shape === "manhole" || (!!t.onFloor && !isRoadway(floorId));
};

/** D196: a name board, the piece that carries a short text (world_sign_texts) */
export const isNameBoard = (typeId: string | undefined): boolean => byId.get(typeId ?? "")?.shape === "nameBoard";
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
  !!below && below.mine && below.id < target.id && target.y >= 2 && !(target.y === 2 && byId.get(below.type)?.shape === "floor");
/** D196: the longest text of a name board, in characters (code points) */
export const SIGN_TEXT_MAX = 32;

/** D151: a bridge deck at sea level */
export const isBridge = (typeId: string | undefined): boolean => byId.get(typeId ?? "")?.shape === "bridge";
/** D161: a piece built on the water at sea level (a bridge, a boat, a buoy): it stands where land would and carries nothing but a bridge's flat deck */
export const isSeaLevel = (typeId: string | undefined): boolean => SEA_LEVEL.has(byId.get(typeId ?? "")?.shape as BlockShape);
/** 2026-12-17 (owner): a boat or a buoy floats at most this many cells from land (a square around it, no neighbour needed; a bridge counts as land, another boat does not) */
export const SEA_PIECE_REACH = 4;
/** the pieces that float (boats and buoys, not a bridge): they are limited by the reach above and do not count as land for it */
const FLOATING = new Set<BlockShape>(["boat", "sailboat", "buoy"]);
export const isFloating = (typeId: string | undefined): boolean => FLOATING.has(byId.get(typeId ?? "")?.shape as BlockShape);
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
  const t = typeId ? byId.get(typeId) : undefined;
  return !!t && TOPLESS.has(t.shape);
};

/**
 * D158: the nature pieces (all but the hedge, a full block) stand only on a block of land (terrain), at any height: a hill of earth carries
 * a tree. D161: so do the street, harbour and winter pieces (not a crate, a full block, nor what floats at sea level)
 */
const GROUND_CATS = new Set<BlockCategory>(["nature", "street", "harbor", "winter"]);
// (D199: furniture and a houseplant, category "interior", also stand on a block: an upper storey's floor of planks)
export const isGroundOnly = (typeId: string | undefined): boolean => {
  const t = typeId ? byId.get(typeId) : undefined;
  // D207: a kick scooter rides the ground like a bicycle, and a manhole cover lies in a road, never on a roof
  return !!t && (GROUND_CATS.has(t.cat) || !!t.vehicle || t.shape === "manhole") && t.shape !== "cube" && !SEA_LEVEL.has(t.shape);
};

/** D225: a chimney stands on a sloping roof piece too: it is drawn with its shaft carried down into the slope */
export const onSlope = (typeId: string | undefined, belowId: string | undefined): boolean =>
  byId.get(typeId ?? "")?.shape === "chimney" && byId.get(belowId ?? "")?.shape === "roof";

/** D143: wall decor hangs on the wall block behind its cell (local -z turned by `rot` quarter turns) */
export const isWallDecor = (typeId: string | undefined): boolean => {
  const t = typeId ? byId.get(typeId) : undefined;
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
  const t = typeId ? byId.get(typeId) : undefined;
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
  const w = byId.get(wallId!)!;
  if (w.cat === "nature") return false;
  const glazed = w.faces.some((f) => f.p === "window" || f.p === "glass");
  return !glazed || WINDOW_DRESSING.has(byId.get(decorId)?.shape as BlockShape);
};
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
  const t = byId.get(typeId);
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
  return wallError(map, typeId, x, y, z, rot) ?? flatError(map, typeId, x, y, z);
}

/** D206: a full block, an arch or stairs (something that holds a neighbour by its side) stands next to (x, y, z) */
const besideWall = (map: Pick<MapView, "typeAt">, x: number, y: number, z: number): boolean =>
  [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => {
    const t = map.typeAt!(x + dx!, y, z + dz!);
    return isWallSurface(t) || byId.get(t ?? "")?.shape === "stairs";
  });

/** D129: nothing stands on a road, a floor or a slab, and those are not put under a block (either would leave a gap in the air); D148: the same for shapes without a flat top */
export function flatError(map: Pick<MapView, "typeAt">, typeId: string, x: number, y: number, z: number): WorldRuleCode | null {
  if (!map.typeAt || y < 1) return null;
  // D143: a decoration hangs on its wall, so a floor below it or under it leaves no gap
  const under = isWallDecor(typeId) ? undefined : map.typeAt(x, y - 1, z);
  // the ground level carries blocks, except a bridge (D151), a boat or a buoy (D161)
  const below = y > 1 || isSeaLevel(under) ? under : undefined;
  // D162: street furniture stands on a road, a pavement or a floor (drawn resting on its top)
  const onFloor = restsOnFloor(typeId, below);
  // Existing parked vehicles retain their original support and height. Reserve new road space for traffic.
  if (isRoadway(below) && (typeId === "car" || typeId === "taxi" || typeId === "van")) return "ON_FLAT";
  // D206: above a pavement or a floor tile a block may hang on a wall beside it (stairs up a wall indoors), as it may over empty air
  if (isFlat(below) && !onFloor && !(isFloorShape(below) && !isRoadway(below) && besideWall(map, x, y, z))) return "ON_FLAT";
  if (isTopless(below) && !onSlope(typeId, below)) return "NOTHING_ON_TOP";
  // D158: trees, plants, rocks, lamps and benches stand on land (level 1 always does), never on a wall, a roof or beside a wall in the air
  if (y > 1 && isGroundOnly(typeId) && !onFloor && byId.get(under ?? "")?.cat !== "terrain") return "ON_GROUND_ONLY";
  const above = map.typeAt(x, y + 1, z);
  if (above === undefined || isWallDecor(above)) return null;
  // D206: the same both ways: a floor tile goes under a block that hangs on a wall beside it
  if (isFlat(typeId) && !(isFloorShape(typeId) && !isRoadway(typeId) && besideWall(map, x, y + 1, z))) return "FLAT_UNDER_BLOCK";
  if (isTopless(typeId) && !onSlope(above, typeId)) return "TOPLESS_UNDER_BLOCK";
  return null;
}

/**
 * D129: would removing the block at (x, y, z) leave something hanging in the air? Every block above the ground must stay connected, through
 * blocks that touch by a face, to a block at level 1 (which always stands on land). A search from each neighbour, bounded: it stops as
 * connected after `limit` blocks or when it leaves `inside` (the part of the map that was read), so it never wrongly refuses.
 */
export function wouldFloat(map: Pick<MapView, "has">, x: number, y: number, z: number, inside: (x: number, z: number) => boolean = () => true, limit = 4000): boolean {
  return floatingAfter(map, x, y, z, inside, limit, true).length > 0;
}

/**
 * The blocks `wouldFloat` is about: those that would be left hanging (a whole detached piece at a time, at most `max` cells in all) if the
 * block at (x, y, z) went. The page shows them when a removal is refused, so the person sees what to take away first.
 */
export function floatingAfter(
  map: Pick<MapView, "has">,
  x: number,
  y: number,
  z: number,
  inside: (x: number, z: number) => boolean = () => true,
  limit = 4000,
  firstOnly = false,
  max = 60,
): Array<[number, number, number]> {
  if (y < 1) return [];
  const gone = cellKey(x, y, z);
  /** the cells reached from the start without touching level 1 or leaving the read part (null: it is grounded) */
  const hanging = (sx: number, sy: number, sz: number, without: boolean): Set<string> | null => {
    const occupied = (a: number, b: number, c: number): boolean => !(without && cellKey(a, b, c) === gone) && map.has(a, b, c);
    const seen = new Set<string>([cellKey(sx, sy, sz)]);
    const queue: Array<[number, number, number]> = [[sx, sy, sz]];
    for (let head = 0; head < queue.length; head++) {
      const [a, b, c] = queue[head]!;
      if (b <= 1 || !inside(a, c) || seen.size > limit) return null;
      for (const [dx, dy, dz] of [[0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0]] as const) {
        const n: [number, number, number] = [a + dx, b + dy, c + dz];
        const key = cellKey(...n);
        if (seen.has(key) || !occupied(...n)) continue;
        seen.add(key);
        queue.push(n);
      }
    }
    return seen;
  };
  const out = new Map<string, [number, number, number]>();
  for (const [dx, dy, dz] of [[0, 1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, -1, 0]] as const) {
    const [a, b, c] = [x + dx, y + dy, z + dz];
    // only what stands now is protected: blocks already hanging (left from before this rule) may be taken away
    if (b < 2 || !map.has(a, b, c) || out.has(cellKey(a, b, c))) continue;
    const cells = hanging(a, b, c, true);
    if (!cells || hanging(a, b, c, false) !== null) continue;
    for (const key of cells) {
      const [kx, ky, kz] = key.split(",").map(Number) as [number, number, number];
      if (out.size < max) out.set(key, [kx, ky, kz]);
    }
    if (firstOnly) break;
  }
  return [...out.values()];
}

/** D144: does a decoration hang on the block at (x, y, z)? (a neighbour on its level whose wall is this cell) */
export function holdsDecor(map: Required<Pick<MapView, "typeAt" | "rotAt">> & Pick<MapView, "decorRots">, x: number, y: number, z: number): boolean {
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    const rots = map.decorRots ? map.decorRots(x + dx, y, z + dz) : isWallDecor(map.typeAt(x + dx, y, z + dz)) ? [map.rotAt(x + dx, y, z + dz) ?? 0] : [];
    for (const r of rots) {
      const [bx, bz] = wallBehind(r);
      if (bx === -dx && bz === -dz) return true;
    }
  }
  return false;
}

/** a foundation block cannot go while anything stands above it in its column; a wall cannot go while decor hangs on it */
export function removalError(map: MapView, x: number, y: number, z: number): WorldRuleCode | null {
  if (y !== 0 && map.typeAt && map.rotAt && holdsDecor({ typeAt: map.typeAt, rotAt: map.rotAt, decorRots: map.decorRots }, x, y, z)) return "HOLDS_DECOR";
  // D154: one of two pieces of decor in a cell: the other keeps the cell taken, nothing can come loose
  if (y !== 0 && (map.decorRots?.(x, y, z).length ?? 0) > 1) return null;
  if (y !== 0) return wouldFloat(map, x, y, z) ? "WOULD_FLOAT" : null;
  // 63: the database's own bound, so blocks built before the 25-level limit still count
  for (let h = 1; h <= 63; h++) if (map.has(x, h, z)) return "FOUNDATION_IN_USE";
  return null;
}

// ---------- the first view: a real coast, preferring the less built side of the centre (spec §3.2) ----------

export interface LandChunk {
  cx: number;
  cz: number;
  land: number;
}

/** the eight sectors around (0,0); the centre chunk counts for none */
const sectorOf = (cx: number, cz: number): number => {
  const a = Math.atan2(cz + 0.5, cx + 0.5);
  return ((Math.floor(((a + Math.PI) / (2 * Math.PI)) * 8) % 8) + 8) % 8;
};

/**
 * Picks the chunk to look at first: the sector with the least land (ties by `seed`, so visitors spread over equal sides), and in it the
 * chunk nearest the centre that borders a chunk without land. A long thin island therefore opens at its side, near the middle.
 */
export function pickCoastChunk(chunks: readonly LandChunk[], seed: number): { cx: number; cz: number; dir: [number, number] } | null {
  const land = chunks.filter((c) => c.land > 0);
  if (!land.length) return null;
  const known = new Map(land.map((c) => [chunkKey(c.cx, c.cz), c.land]));
  // a chunk next to a chunk without land surely has a shore cell: the outermost land cell towards that side faces water
  const frontier = land.filter((c) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => !known.has(chunkKey(c.cx + dx!, c.cz + dz!))));
  const pool = frontier.length ? frontier : land;
  const outer = pool.filter((c) => c.cx !== 0 || c.cz !== 0);
  if (!outer.length) return { cx: 0, cz: 0, dir: [0, 1] };
  const sums = new Array<number>(8).fill(-1);
  for (const c of land) if (c.cx !== 0 || c.cz !== 0) sums[sectorOf(c.cx, c.cz)] = Math.max(0, sums[sectorOf(c.cx, c.cz)]!) + c.land;
  const present = [...new Set(outer.map((c) => sectorOf(c.cx, c.cz)))];
  const least = Math.min(...present.map((s) => sums[s]!));
  const ties = present.filter((s) => sums[s] === least).sort((a, b) => a - b);
  const sector = ties[Math.abs(seed) % ties.length]!;
  const inSector = outer.filter((c) => sectorOf(c.cx, c.cz) === sector);
  inSector.sort((a, b) => a.cx * a.cx + a.cz * a.cz - (b.cx * b.cx + b.cz * b.cz) || a.cx - b.cx || a.cz - b.cz);
  const best = inSector[0]!;
  const angle = ((sector + 0.5) / 8) * 2 * Math.PI - Math.PI;
  return { cx: best.cx, cz: best.cz, dir: [Math.cos(angle), Math.sin(angle)] };
}

/** a foundation cell of the chunk with an empty side, the outermost in direction `dir`; null when the chunk has none */
export function findShore(map: Pick<MapView, "has">, cx: number, cz: number, dir: readonly [number, number]): { x: number; z: number } | null {
  let best: { x: number; z: number; score: number } | null = null;
  for (let x = cx * WORLD.chunk; x < (cx + 1) * WORLD.chunk; x++) {
    for (let z = cz * WORLD.chunk; z < (cz + 1) * WORLD.chunk; z++) {
      if (!map.has(x, 0, z)) continue;
      if (map.has(x + 1, 0, z) && map.has(x - 1, 0, z) && map.has(x, 0, z + 1) && map.has(x, 0, z - 1)) continue;
      const score = x * dir[0] + z * dir[1];
      if (!best || score > best.score) best = { x, z, score };
    }
  }
  return best ? { x: best.x, z: best.z } : null;
}

// ---------- the compact form of a chunk on the wire (D128): about a third of plain tuples before compression ----------

export interface PlacedBlock {
  id: number;
  x: number;
  y: number;
  z: number;
  type: string;
  rot: number;
}

/** types: the chunk's palette; data: 5 numbers per block, by id: id step from the previous one, x and z inside the chunk, y, palette index × 4 + turn */
export function packChunk(cx: number, cz: number, blocks: readonly PlacedBlock[]): { types: string[]; data: number[] } {
  const types: string[] = [];
  const index = new Map<string, number>();
  const data: number[] = [];
  let last = 0;
  for (const b of [...blocks].sort((p, q) => p.id - q.id)) {
    let t = index.get(b.type);
    if (t === undefined) {
      t = types.length;
      types.push(b.type);
      index.set(b.type, t);
    }
    data.push(b.id - last, b.x - cx * WORLD.chunk, b.y, b.z - cz * WORLD.chunk, t * 4 + b.rot);
    last = b.id;
  }
  return { types, data };
}

export function unpackChunk(cx: number, cz: number, types: readonly string[], data: readonly number[]): PlacedBlock[] {
  const out: PlacedBlock[] = [];
  let id = 0;
  for (let i = 0; i + 4 < data.length; i += 5) {
    id += data[i]!;
    const rt = data[i + 4]!;
    out.push({ id, x: cx * WORLD.chunk + data[i + 1]!, y: data[i + 2]!, z: cz * WORLD.chunk + data[i + 3]!, type: types[rt >> 2] ?? "", rot: rt & 3 });
  }
  return out;
}
