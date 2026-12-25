/** What a block type of the catalog is: its kinds, shapes, surfaces and flags, and the tabs of the palette. */
import type { LetterPrice } from "../letters.js";
import type { Achievement, UnlockGroup } from "./unlocks.js";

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
  /**
   * the colour a person would call this block by (#rrggbb), for its name in a text. It is the block's own colour: the page moves its
   * lightness to what can be read on the dark or on the light theme (.block-name)
   */
  color: string;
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
