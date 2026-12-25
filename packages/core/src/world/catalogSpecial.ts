/** The catalog, part three: the unique pieces (D167), the rare pieces (D191), the letters and the keyboard of the Easter egg. */
import type { BlockShape, Face } from "./blockTypes.js";
import { add, COST, f, list } from "./catalogDraft.js";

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

/** in the order of the catalog */
export function addSpecialBlocks(): void {
  // ---- unique pieces (20, D167): one of a kind, opened by learned letters (UNLOCK_GROUPS in catalog.ts) ----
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
  for (const [ch, glyph] of Object.entries(GLYPHS)) {
    list.push({ id: `letter_${ch.toLowerCase()}`, cat: "letters", shape: "letter", color: "#e6e0d4", cost: COST.letters, terrain: false, rotatable: true, tab: "letters", glyph,
      faces: [f("plain", "#324255"), f("marble", "#fffaf0", "#e4e0d7")] });
  }

  // ---- the Easter egg: a marble keyboard monument, shown when the search is exactly "TypeGuru" ----
  list.push({ id: "keyboard_statue", cat: "letters", shape: "keyboard", color: "#e6e0d4", cost: 100, terrain: false, rotatable: true, tab: "letters", secret: "typeguru", faces: [f("stoneBricks", "#9e9e98", "#7c7c76"), f("marble", "#f4f2ec", "#c9cad4"), f("marble", "#ffffff", "#d8d8e0")] });
}
