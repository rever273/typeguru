// Which parts of the world's pieces move, and how each motion is called (its shader: motionShader.ts, motionLines.ts).

/**
 * what moves: plants sway in the wind, boats and buoys rock on the water (the whole shape); and single parts of a few pieces
 * (2026-12-14, owner: "the torch's flame moves, the teleporter and others a little animation of their own"):
 * `flame` a torch's tongues flicker and lean; `rings` the teleporter's rings of light rise and fade, its pad pulses, its orbs bob;
 * `sails` a windmill's sails turn; `wheel` and `cabins` a Ferris wheel turns and its cabins hang upright; `spin` a globe turns on its axis;
 * `glow` crystals and runes breathe; `blink` an antenna's light flashes; `swirl` a magic portal's whirl turns;
 * and (the owner's second list) `flag` a banner's cloth waves; `stop`, `ready`, `go` a traffic light's lamps take turns; `windows` now and
 * then a window is lit from inside (the cube windows: see windowLight in cubeMaterial)
 */
export type Motion =
  | "sway" | "bob" | "flame" | "rings" | "sails" | "wheel" | "cabins" | "spin" | "glow" | "blink" | "swirl"
  | "flag" | "stop" | "ready" | "go" | "windows" | "pennant"
  // 2026-12-19 (owner's list): fountain water, chimney smoke, an air conditioner's fan, awnings, a sailboat's sails, lamps, string lights
  // and baubles, neon, lava and the paint of cars
  | "water" | "smoke" | "fan" | "awning" | "sail" | "flicker" | "twinkle" | "baubles" | "neon" | "lava" | "paint";
const SWAY = new Set(["treeOak", "treePine", "treeBirch", "treePalm", "bush", "flowers"]);
const BOB = new Set(["boat", "sailboat", "buoy"]);
/** the moving parts, by shape and face index (the face numbers of shapes.ts) */
const PARTS: Readonly<Record<string, Readonly<Record<number, Motion>>>> = {
  torch: { 1: "flame" },
  teleporter: { 1: "rings" },
  windmill: { 1: "sails", 2: "sails" },
  ferrisWheel: { 0: "wheel", 1: "cabins", 2: "cabins" },
  globe: { 0: "spin" },
  crystal: { 0: "glow" },
  crystalTree: { 1: "glow" },
  runeStone: { 1: "glow" },
  dragonEgg: { 2: "glow" },
  beacon: { 1: "glow" },
  antenna: { 1: "blink" },
  banner: { 0: "flag", 1: "flag" },
  trafficLight: { 1: "stop", 2: "ready", 3: "go" },
  // D172 achievement pieces: the chequered flag flutters, the comet, the diamond and the owl's eyes glow
  raceFlag: { 1: "pennant" },
  comet: { 1: "glow" },
  gem: { 0: "glow" },
  owl: { 1: "glow" },
  fountain: { 1: "water" },
  chimney: { 2: "smoke" },
  chimneySlope: { 2: "smoke" },
  acUnit: { 0: "fan" },
  awning: { 0: "awning" },
  lamp: { 1: "flicker" },
  gardenLantern: { 1: "flicker" },
  wallLamp: { 1: "flicker" },
  sconce: { 1: "flicker" },
  floorLamp: { 1: "flicker" },
  floodlight: { 1: "flicker" },
  garland: { 1: "twinkle" },
  xmasTree: { 2: "baubles", 3: "baubles" },
  neonSign: { 1: "neon", 2: "neon" },
  car: { 0: "paint" },
  van: { 0: "paint" },
};
/** the motion of a block shape's face (`face`: its index; `pattern`: its picture) */
export function motionOf(shape: string, face?: number, pattern?: string): Motion | undefined {
  if (SWAY.has(shape)) return "sway";
  if (shape === "sailboat" && face === 2) return "sail";
  if (BOB.has(shape)) return "bob";
  if (pattern === "portal") return "swirl";
  if (pattern === "window") return "windows";
  if (pattern === "lava") return "lava";
  // the neon cubes (the only cubes that glow)
  if (shape === "cube" && pattern === "light") return "neon";
  return face === undefined ? undefined : PARTS[shape]?.[face];
}
