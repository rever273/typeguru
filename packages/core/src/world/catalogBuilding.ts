/** The catalog, part one: land and what a building is made of (terrain, stone, wood, walls, colours, floors, architecture). */
import type { BlockShape, Face, Pattern } from "./blockTypes.js";
import { add, box, f } from "./catalogDraft.js";

/** in the order of the catalog (its ids and their order never change) */
export function addBuildingBlocks(): void {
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
  const floor = (id: string, top: Face, side: Face = top, shape: BlockShape = "floor") => box(id, "roads", side, top, side, shape);
  floor("asphalt", ASPHALT);
  floor("asphalt_line", f("line", "#3d4045", "#f2f2f2"), ASPHALT);
  floor("asphalt_yellow_line", f("line", "#3d4045", "#f2c230"), ASPHALT);
  floor("crosswalk", f("zebra", "#3d4045", "#f2f2f2"), ASPHALT);
  floor("bike_lane", f("asphalt", "#5f8a5f", "#6f9a6f"));
  floor("sidewalk", f("tiles", "#c9c6bd", "#aeaba2"));
  floor("paving_grey", f("paving", "#a5a29b", "#8a8780"));
  floor("paving_red", f("paving", "#b86a55", "#9a5544"));
  floor("garden_path", f("paving", "#d8c9a0", "#bfae84"));
  floor("cobble_pavers", f("cobble", "#8a847a", "#6f6a61"));
  floor("brick_path", f("herring", "#b8654a", "#9a523a"), f("herring", "#b8654a", "#9a523a"));
  floor("gravel_path", f("gravel", "#b8b0a0", "#9a9282"));
  floor("marble_tiles", f("tiles", "#eeeeea", "#c9c9c9"));
  floor("checker_floor", f("checker", "#f0f0f0", "#2b2d31"));
  floor("terracotta_floor", f("tiles", "#c9714a", "#a85c3a"));
  // indoor floors laid inside a home (its ground storey has a floor since recipe v3)
  floor("oak_parquet", f("parquet", "#c9955c", "#a7773f"));
  floor("walnut_parquet", f("herring", "#7a4e34", "#5a3824"), f("herring", "#7a4e34", "#5a3824"));
  floor("floorboards", f("planks", "#d6b07a", "#b8915a"), f("planks", "#d6b07a", "#b8915a"));
  floor("tatami", f("fabric", "#cdc98e", "#bdb877"), f("fabric", "#cdc98e", "#bdb877"));
  floor("slate_floor", f("tiles", "#5f666e", "#474d54"));
  floor("curb", f("panel", "#b5b5b0", "#9a9a95"), f("panel", "#b5b5b0", "#9a9a95"), "slab");

  // ---- architecture (24) ----
  const arch = (id: string, shape: BlockShape, faces: Face[]) => add(id, "architecture", shape, faces);
  const STONE_B = f("stoneBricks", "#a5a5a0", "#86867f");
  const OAK = f("planks", "#c49a63", "#a37a48");
  const BRICK = f("bricks", "#c8654f", "#e5d6c3");
  arch("stairs_stone", "stairs", [STONE_B, STONE_B, STONE_B]);
  arch("stairs_wood", "stairs", [OAK, OAK, OAK]);
  arch("stairs_brick", "stairs", [BRICK, BRICK, BRICK]);
  arch("slab_stone", "slab", [f("panel", "#b5b5b0", "#9a9a95"), f("panel", "#b5b5b0", "#9a9a95"), f("panel", "#b5b5b0", "#9a9a95")]);
  arch("slab_wood", "slab", [OAK, OAK, OAK]);
  arch("slab_concrete", "slab", [f("noise", "#b8b8b4", "#a5a5a1"), f("noise", "#b8b8b4", "#a5a5a1"), f("noise", "#b8b8b4", "#a5a5a1")]);
  // D168: a thin striped sheet of linen, as the velarium drawn over an amphitheatre's seats
  arch("canvas", "slab", [f("fabric", "#f1e8d0", "#d9c69a"), f("fabric", "#f1e8d0", "#d9c69a"), f("plain", "#e6dcc0")]);
  const roof = (id: string, c: string, a: string, p: Pattern = "roof") => arch(id, "roof", [f(p, c, a), f("planks", "#a37a48", "#8a6238")]);
  roof("roof_red", "#b8543a", "#8f3f2a");
  roof("roof_slate", "#4f5862", "#3c434b");
  roof("roof_green", "#5f9a6a", "#4a8055");
  roof("roof_blue", "#3f6aa0", "#2f5486");
  roof("roof_thatch", "#c9a656", "#a8873e", "straw");
  arch("window_white", "cube", [f("plaster", "#f4f1ea", "#e2ddd2"), f("window", "#f4f4f0", "#8fcbe6"), f("plaster", "#f4f1ea", "#e2ddd2")]);
  arch("window_wood", "cube", [OAK, f("window", "#8a5a3b", "#8fcbe6"), OAK]);
  arch("window_shutters", "cube", [f("plaster", "#efe2bf", "#ddcfa8"), f("window", "#3f7a5a", "#8fcbe6"), f("plaster", "#efe2bf", "#ddcfa8")]);
  arch("glass_pane", "panel", [f("glass", "#bfe6f2", "#ffffff"), f("plain", "#e8e8e4")]);
  // D199: each door has a mat (2) in its own colours that covers the ground of the doorway
  arch("door_wood", "door", [f("door", "#8a5a3b", "#d8b048"), f("plain", "#6e4630"), f("fabric", "#8a6a45", "#a07a4f")]);
  arch("door_red", "door", [f("door", "#b8403a", "#e8c24a"), f("plain", "#8f332e"), f("fabric", "#8f332e", "#a8443a")]);
  arch("door_glass", "door", [f("window", "#3a3d42", "#9fd3ea"), f("plain", "#3a3d42"), f("tiles", "#a5a8ad", "#868a90")]);
  arch("column_white", "column", [f("marble", "#f1eee6", "#d2cfc6")]);
  arch("column_stone", "column", [f("stone", "#a5a5a0", "#8a8a85")]);
  arch("arch_stone", "arch", [STONE_B]);
  arch("arch_brick", "arch", [BRICK]);
  arch("fence_wood", "fence", [f("planks", "#a8794a", "#8a6238")]);
  arch("fence_iron", "fence", [f("metal", "#3a3d42", "#2a2d31")]);
  // D165: a floodlight: a lamp head (a glowing lens) tilted up on a post; turned like any block, so it can be aimed; it stands on any block
  // TG_013: chimney stacks; a narrow shaft with a wider cap, for the roofs of homes (nothing stands on one)
  // 2026-12-19: the smoke rising from a chimney (sky.ts)
  const SMOKE = f("plain", "#e6e6e2");
  arch("chimney_brick", "chimney", [f("bricks", "#b5573f", "#d8c8b0"), f("stoneBricks", "#8a8a85", "#6e6e69"), SMOKE]);
  arch("chimney_stone", "chimney", [f("stoneBricks", "#a5a5a0", "#86867f"), f("stoneBricks", "#8a8a85", "#6e6e69"), SMOKE]);
  arch("chimney_dark", "chimney", [f("bricks", "#4f4b4a", "#8f8b88"), f("stoneBricks", "#5c5c5c", "#444444"), SMOKE]);
  arch("floodlight", "floodlight", [f("metal", "#3a3d42", "#2a2d31"), f("light", "#fffbe0", "#ffe9a0")]);
  // D151: bridges (deck on top, beams, posts and rails): built at sea level like land, nothing stands on them
  arch("bridge_wood", "bridge", [f("planks", "#b5895a", "#946d44"), f("planks", "#6e4a32", "#5a3a26")]);
  arch("bridge_stone", "bridge", [f("paving", "#a5a29b", "#8a8780"), f("stoneBricks", "#9e9e98", "#7c7c76")]);
  // 2026-12-21: footbridges, the same kind as the bridges (sea level, nothing on top), narrower, with a low rail: for the sides of a road bridge,
  // joined to a pavement; the people of the street walk over them (walkers.ts). Their shapes are drawn from the id (shapes.ts)
  arch("footbridge_wood", "bridge", [f("planks", "#b5895a", "#946d44"), f("planks", "#6e4a32", "#5a3a26")]);
  arch("footbridge_stone", "bridge", [f("paving", "#a5a29b", "#8a8780"), f("stoneBricks", "#9e9e98", "#7c7c76")]);
}
