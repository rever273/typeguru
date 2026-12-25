/** The catalog, part two: wall decor, furniture, nature, fantasy, space, the street, the harbour and winter. */
import type { BlockShape, Face } from "./blockTypes.js";
import { add, box, f, list } from "./catalogDraft.js";

/** in the order of the catalog */
export function addDecorBlocks(): void {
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
  const nat = (id: string, shape: BlockShape, faces: Face[]) => add(id, "nature", shape, faces);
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
  nat("bench", "bench", [f("planks", "#b07a45", "#8f6238"), f("metal", "#3a3d42", "#2a2d31")]);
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
}
