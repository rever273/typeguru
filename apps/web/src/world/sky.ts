import * as THREE from "three";

/**
 * 2026-12-14 (owner): the world breathes a little. Trees, bushes, flowers and grass sway in the wind, boats and buoys rock on the water,
 * cloud shadows drift over the land and the sea, and the light differs a little with the player's time of day (always a bright day).
 * Everything moves in the vertex and fragment shaders of the existing materials: no extra meshes, draw calls or uploads. It moves with the
 * birds' loop (engine ambientStep: the beautiful look, a visible tab, somebody active, no reduced motion); otherwise it simply stands.
 */

/** seconds of the ambient loop (the same clock as the waves) */
export const worldTime = { value: 0 };
/** 1 in the beautiful look (0: straight trees and still boats, as in the simple look, icons and plan pictures) */
export const worldMotion = { value: 0 };
/** how much a cloud takes from the direct sunlight (0: no clouds) */
export const cloudStrength = { value: 0 };
/** where the cloud pattern has drifted to, in cells */
const cloudDrift = { value: new THREE.Vector2() };

/** cells per repeat of the cloud pattern, and its drift in cells a second */
const CLOUD_SPAN = 150;
/** the weight of the first of the two samples, and where the mix turns from clear to a full cloud (measured with the pattern) */
const CLOUD_MIX = 0.58;
let cloudEdges: [number, number] = [0.5, 0.7];
const CLOUD_WIND: readonly [number, number] = [0.55, 0.22];
/** the share of the direct sunlight a thick cloud takes in the beautiful look: shade, never a dull day */
export const CLOUD_SHADE = 0.3;

export function setSkyTime(seconds: number): void {
  worldTime.value = seconds;
  cloudDrift.value.set(seconds * CLOUD_WIND[0], seconds * CLOUD_WIND[1]);
}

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
/** motions that only change the brightness of a glowing face (MeshBasic: no normals to turn) */
const GLOWS = new Set<Motion>(["flame", "rings", "glow", "blink", "swirl", "stop", "ready", "go", "water", "flicker", "twinkle", "baubles", "neon", "lava", "paint"]);

/** 2026-12-19: the other paints of cars and vans (linear colours); each vehicle picks one by its place, or keeps its own (index 0) */
const PAINTS = ["#3b6fd6", "#eeeeea", "#2a2c30", "#a9adb3", "#3f8a55", "#e07a2a", "#7a2f8a"].map((h) => {
  const c = new THREE.Color(h);
  return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`;
});

/**
 * `windowLit(uv, seed)`: 1 where a window's panes (the window picture: four panes, see textures.ts) are lit from inside, 0 elsewhere.
 * About a quarter of the windows are lit at a time; each one changes at its own moment about every 40 seconds, in a short fade.
 * `seed`: the cell and the face. Needs worldTime.
 */
export const WINDOW_LIT = `
float windowHash(float x) { return fract(sin(x) * 43758.5453); }
float windowLit(vec2 uv, vec3 seed) {
  vec2 f = fract(uv);
  vec2 g = step(0.5, f);
  vec2 off = abs(f - (0.305 + g * 0.39));
  if (max(off.x, off.y) > 0.165) return 0.0;
  float h = windowHash(dot(seed, vec3(12.9898, 78.233, 37.719)));
  float cyc = worldTime / 41.0 + h * 9.0;
  float i = floor(cyc);
  float a = step(0.74, windowHash(i * 17.13 + h * 91.7));
  float b = step(0.74, windowHash((i + 1.0) * 17.13 + h * 91.7));
  return mix(a, b, smoothstep(0.95, 1.0, fract(cyc)));
}`;
/** a warm room light in the lit panes, keeping a little of the glass's own picture */
export const WINDOW_LIGHT = `outgoingLight = mix(outgoingLight, vec3(1.0, 0.66, 0.22) * (0.8 + 0.3 * dot(outgoingLight, vec3(0.33))), 0.78 * windowLit(vMapUv, vWinSeed));`;

/** a vehicle's paint by its place: 0 keeps its own, 1.. one of PAINTS (kept in vMotionGlow; always, with or without motion) */
const PAINT_PICK = `{
  #ifdef USE_INSTANCING
    vec2 paintSite = instanceMatrix[3].xz;
  #else
    vec2 paintSite = vec2(0.0);
  #endif
  vMotionGlow = paintSite == vec2(0.0) ? 0.0 : floor(fract(sin(dot(paintSite, vec2(12.9898, 78.233))) * 43758.5453) * 8.0);
}`;

/** the place of the instance (its cell), for a phase of its own: neighbours never move in step */
const SITE = `
  #ifdef USE_INSTANCING
    vec2 site = instanceMatrix[3].xz;
  #else
    vec2 site = vec2(0.0);
  #endif`;

/** turns `v` about the axis through `c` (a unit vector `n`) by `a`; `w` 1 for a point, 0 for a direction */
const TURN = `
vec3 motionTurn(vec3 v, vec3 c, vec3 n, float a, float w) {
  vec3 d = v - c * w;
  float co = cos(a), si = sin(a);
  return c * w + d * co + cross(n, d) * si + n * dot(n, d) * (1.0 - co);
}`;

/**
 * `motionMove(v, p, w, ph)`: where the motion takes `v` (a point when `w` = 1, a direction when 0) of the vertex at `p`; `ph` the phase
 * of the instance. Only the parts that turn or shift as a whole move directions too (their normals turn with them).
 */
function mover(motion: Motion): string {
  switch (motion) {
    case "sails": {
      // the sails, the spars and the hub at the windmill's front (+z), round the hub's axis; not the axle's back, the door or the tower
      return `
      bool motionPart(vec3 p) { return p.z > 0.3 && p.y > 0.22 && abs(p.z - 0.34) > 0.003; }
      vec3 motionMove(vec3 v, vec3 p, float w, float ph) {
        if (!motionPart(p)) return v;
        return motionTurn(v, vec3(0.0, 0.64, 0.36), vec3(0.0, 0.0, 1.0), -(worldTime * 0.9 + ph), w);
      }`;
    }
    case "wheel":
      return `
      vec3 motionMove(vec3 v, vec3 p, float w, float ph) {
        return motionTurn(v, vec3(0.0, 0.52, 0.0), vec3(0.0, 0.0, 1.0), worldTime * 0.25 + ph, w);
      }`;
    case "cabins":
      // each cabin (and its roof, but not the axle or the A-frames) follows its point on the rim and stays upright
      return `
      vec3 motionMove(vec3 v, vec3 p, float w, float ph) {
        if (abs(p.z) > 0.1) return v;
        vec2 d = p.xy - vec2(0.0, 0.52) + vec2(0.0, 0.05);
        if (length(d) < 0.2) return v;
        float a = floor(atan(d.y, d.x) / 0.785398 + 0.5) * 0.785398;
        vec3 rim = vec3(0.4 * cos(a), 0.52 + 0.4 * sin(a), 0.0);
        vec3 moved = motionTurn(rim, vec3(0.0, 0.52, 0.0), vec3(0.0, 0.0, 1.0), worldTime * 0.25 + ph, 1.0);
        return v + (moved - rim) * w;
      }`;
    case "fan":
      // the fan blades and hub in front of the box (z > -0.195), round the hub at (0.12, 0.7)
      return `
      vec3 motionMove(vec3 v, vec3 p, float w, float ph) {
        if (p.z < -0.195 || length(p.xy - vec2(0.12, 0.7)) > 0.125) return v;
        return motionTurn(v, vec3(0.12, 0.7, 0.0), vec3(0.0, 0.0, 1.0), worldTime * 7.0 + ph, w);
      }`;
    case "spin":
      // the globe's axis leans with its rod (turned 0.4 about z)
      return `
      vec3 motionMove(vec3 v, vec3 p, float w, float ph) {
        return motionTurn(v, vec3(0.0, 0.56, 0.0), vec3(-0.389418, 0.921061, 0.0), worldTime * 0.45 + ph, w);
      }`;
    default:
      return "";
  }
}

/** the vertex body of a motion: changes `transformed` (and for the glowing faces `vMotionGlow`) inside `if (worldMotion > 0.0)` */
function body(motion: Motion | "tuft"): string {
  switch (motion) {
    case "bob":
      return `
      float ph = dot(site, vec2(0.71, 0.53));
      float roll = worldMotion * 0.06 * sin(worldTime * 1.25 + ph);
      float pitch = worldMotion * 0.035 * sin(worldTime * 0.93 + ph * 1.7);
      float lift = worldMotion * 0.03 * sin(worldTime * 1.1 + ph * 0.6);
      vec3 p = transformed - vec3(0.0, 0.85, 0.0);
      float c = cos(roll), s = sin(roll);
      p.xy = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
      c = cos(pitch); s = sin(pitch);
      p.zy = vec2(c * p.z - s * p.y, s * p.z + c * p.y);
      transformed = p + vec3(0.0, 0.85 + lift, 0.0);`;
    case "sway":
    case "tuft":
      return `
      float gust = 0.6 + 0.4 * sin(worldTime * 0.41 - dot(site, vec2(0.045, 0.031)));
      float h = max(transformed.y - ${motion === "tuft" ? "0.0" : "0.12"}, 0.0);
      float bend = worldMotion * gust * ${motion === "tuft" ? "h * 0.3" : "(0.012 * h + 0.026 * h * h)"};
      transformed.x += bend * sin(worldTime * 1.7 + site.x * 0.37 + site.y * 0.23);
      transformed.z += bend * 0.6 * sin(worldTime * 1.3 + site.x * 0.21 - site.y * 0.33);`;
    case "flame":
      // the tongues (from y 0.66 up) stretch and narrow in a quick uneven flicker and lean more towards their tips; taller is brighter
      return `
      float ph = dot(site, vec2(0.71, 0.53));
      float t = worldTime;
      float f = 0.5 * sin(t * 9.0 + ph) + 0.33 * sin(t * 13.7 + ph * 1.9 + transformed.x * 9.0) + 0.17 * sin(t * 23.0 + ph * 0.7);
      float k = max(transformed.y - 0.66, 0.0);
      float lean = k * k * 0.32;
      transformed.xz *= 1.0 - 0.09 * f * min(k * 4.0, 1.0);
      transformed.y = 0.66 + k * (1.0 + 0.15 * f);
      transformed.x += lean * sin(t * 3.1 + ph + transformed.z * 7.0);
      transformed.z += lean * 0.8 * sin(t * 2.6 + ph * 1.3 + transformed.x * 7.0);
      vMotionGlow = 1.0 + 0.1 * f;`;
    case "rings":
      // three rings rise one after another from the pad to the top, growing out of nothing and fading away; the pad breathes, the orbs bob
      return `
      float ph = dot(site, vec2(0.71, 0.53));
      vec3 p = transformed;
      float r = length(p.xz);
      if (p.y > 0.2 && r < 0.36) {
        float c = 0.35 + 0.25 * floor((p.y - 0.225) / 0.25);
        float u = fract(worldTime * 0.2 + (c - 0.35) / 0.75 + ph * 0.1);
        float s = smoothstep(0.0, 0.18, u) * smoothstep(1.0, 0.75, u);
        float y = 0.2 + u * 0.75;
        vec2 dir = p.xz / max(r, 0.0001);
        transformed.xz = dir * (0.23 + y * 0.12 + (r - (0.23 + c * 0.12)) * s);
        transformed.y = y + (p.y - c) * s;
        vMotionGlow = 0.55 + 0.6 * s;
      } else if (p.y > 0.85) {
        float k = floor(atan(p.z, p.x) * 0.477465 + 0.5);
        transformed.y += 0.03 * sin(worldTime * 1.8 + k * 2.1 + ph);
        vMotionGlow = 1.0 + 0.12 * sin(worldTime * 1.8 + k * 2.1 + ph);
      } else vMotionGlow = 1.0 + 0.12 * sin(worldTime * 2.2 + ph);`;
    case "glow":
      // a slow breath and a shimmer climbing the crystal
      return `
      float ph = dot(site, vec2(0.71, 0.53));
      vMotionGlow = 0.98 + 0.1 * sin(worldTime * 1.5 + ph) + 0.06 * sin(worldTime * 3.2 - transformed.y * 9.0 + ph);`;
    case "blink":
      return `
      float ph = dot(site, vec2(0.71, 0.53));
      vMotionGlow = 0.6 + 0.55 * pow(max(sin(worldTime * 2.4 + ph), 0.0), 6.0);`;
    case "swirl":
      return `
      vMotionGlow = dot(site, vec2(0.71, 0.53));`;
    case "stop":
    case "ready":
    case "go": {
      // a ten-second round: green, a second of amber, red; each crossing at its own point of the round
      const lit = { go: "step(u, 0.42)", ready: "step(0.42, u) * step(u, 0.52)", stop: "step(0.52, u)" }[motion];
      return `
      float u = fract(worldTime * 0.1 + fract(dot(site, vec2(0.371, 0.529))));
      vMotionGlow = 0.3 + 0.72 * ${lit};`;
    }
    case "flag":
      // the cloth hangs from its rod (y 0.88) in front of the wall (z -0.44 to -0.415): waves run down and across it, more towards its
      // tails, and it swings a little; the rod and the brackets stay
      return `
      float ph = dot(site, vec2(0.71, 0.53));
      vec3 p = transformed;
      if (p.y < 0.85 && p.z < -0.38) {
        float hang = clamp((0.88 - p.y) / 0.76, 0.0, 1.0);
        float arg = worldTime * 2.3 + ph - p.y * 7.0 + p.x * 5.0;
        transformed.z += hang * (0.012 + 0.034 * sin(arg));
        transformed.x += hang * hang * 0.035 * sin(worldTime * 0.9 + ph);
      }`;
    case "windows":
      return "";
    case "water":
      // the jet on top springs up and down; the water shimmers (its picture runs down the streams and over the basins: the fragment part)
      return `
      float ph = dot(site, vec2(0.71, 0.53));
      if (transformed.y > 0.69 && length(transformed.xz) < 0.07) transformed.y = 0.69 + (transformed.y - 0.69) * (1.0 + 0.22 * sin(worldTime * 4.3 + ph));
      vMotionGlow = 1.0 + 0.07 * sin(worldTime * 2.6 + ph + transformed.y * 6.0);`;
    case "smoke":
      // four puffs (built tiny inside the cap, their number in uv.x - 10) rise from the chimney, grow, drift and are gone; without
      // motion they stay unseen inside the cap
      return `
      if (uv.x > 9.5) {
        float ph = dot(site, vec2(0.71, 0.53));
        float k = uv.x - 10.0;
        float u = fract(worldTime * 0.18 + k / 4.0 + ph * 0.13);
        float s = (0.1 + 0.2 * u) * smoothstep(0.0, 0.12, u) * (1.0 - smoothstep(0.65, 1.0, u));
        vec3 c = vec3(0.05 * sin(k * 2.1 + ph) + u * u * 0.3, 1.02 + u * 0.95, 0.05 * cos(k * 1.7 + ph) + u * 0.12 * sin(worldTime * 0.3 + ph));
        transformed = c + (position - vec3(0.0, 0.93, 0.0)) * 100.0 * s;
      }`;
    case "awning":
      // the canvas lifts a little in the wind, more towards its front edge and its hanging hem
      return `
      float ph = dot(site, vec2(0.71, 0.53));
      vec3 p = transformed;
      if (p.y > 0.5) {
        float k = clamp((p.z + 0.5) / 0.55, 0.0, 1.0);
        float hem = smoothstep(0.66, 0.56, p.y);
        float wave = sin(worldTime * 2.1 + ph + p.x * 6.0);
        transformed.y += k * k * 0.012 * wave;
        transformed.z += hem * 0.018 * (0.5 + 0.5 * wave);
      }`;
    case "sail":
      // the sails fill and slacken (their belly, x 0.105), then rock with the boat
      return `
      {
        float ph0 = dot(site, vec2(0.71, 0.53));
        transformed.x *= 1.0 + 0.35 * sin(worldTime * 0.8 + ph0);
      }
      ${body("bob")}`;
    case "flicker":
      // a lamp's light lives a little, and now and then it dips for a moment
      return `
      float ph = dot(site, vec2(0.71, 0.53));
      float dip = step(0.992, fract(sin(floor(worldTime * 4.0 + ph * 3.0) * 12.9898 + ph) * 43758.5453));
      vMotionGlow = 1.0 + 0.03 * sin(worldTime * 7.3 + ph) + 0.02 * sin(worldTime * 12.1 + ph * 2.0) - 0.3 * dip;`;
    case "twinkle":
      // each bulb of the string (x -0.375 + k 0.15) in its own slow beat
      return `
      float ph = dot(site, vec2(0.71, 0.53));
      float bulb = floor((position.x + 0.45) / 0.15);
      vMotionGlow = 0.7 + 0.4 * (0.5 + 0.5 * sin(worldTime * 2.2 + bulb * 2.4 + ph));`;
    case "baubles":
      // the tree's baubles (five a tier, the tier by height) shine in turn; the star breathes
      return `
      float ph = dot(site, vec2(0.71, 0.53));
      float bulb = 0.0;
      if (position.y < 0.8) {
        float tier = floor((position.y - 0.1) / 0.21);
        bulb = tier * 5.0 + mod(floor((atan(position.z, position.x) - tier * 0.6) / 1.256637 + 0.5) + 5.0, 5.0);
      }
      vMotionGlow = 0.75 + 0.35 * (0.5 + 0.5 * sin(worldTime * 1.8 + bulb * 2.1 + ph));`;
    case "neon":
      // neon burns steadily and now and then dims a little for a moment: a soft, slow waver, not a flash (whole glowing cubes use it too)
      return `
      float ph = dot(site, vec2(0.71, 0.53));
      float u = fract(worldTime * 0.03 + fract(ph * 0.37));
      vMotionGlow = 1.0 - 0.12 * smoothstep(0.0, 0.01, u) * (1.0 - smoothstep(0.03, 0.04, u)) * (0.5 + 0.5 * sin(worldTime * 5.0 + ph));`;
    case "lava":
      // molten rock breathes slowly (its picture creeps: the fragment part)
      return `
      float ph = dot(site, vec2(0.71, 0.53));
      vMotionGlow = 1.0 + 0.08 * sin(worldTime * 0.9 + ph + transformed.x * 2.0 + transformed.z * 1.3);`;
    case "paint":
      return "";
    case "pennant":
      // a flag on a pole (x from 0.025 out to 0.525, y 0.55 to 0.95): waves run out along it, larger towards its free edge
      return `
      float ph = dot(site, vec2(0.71, 0.53));
      float k = clamp((transformed.x - 0.025) / 0.5, 0.0, 1.0);
      transformed.z += k * 0.06 * sin(worldTime * 4.2 + ph - transformed.x * 9.0);
      transformed.y -= k * k * 0.03 * (0.6 + 0.4 * sin(worldTime * 1.7 + ph));`;
    default: // the parts that turn or shift: sails, wheel, cabins, spin
      return `
      float ph = dot(site, vec2(0.71, 0.53));
      transformed = motionMove(transformed, position, 1.0, ph);`;
  }
}

/**
 * 2026-12-23: the motions one shared mesh can carry (mergedParts.ts), by the number its vertices name: swaying plants, and the faces that
 * only change their brightness or colour. Parts that turn or shift, water, smoke and molten rock keep materials of their own.
 */
export const MERGED_MOTIONS: readonly Motion[] = ["sway", "windows", "paint", "flame", "glow", "blink", "stop", "ready", "go", "flicker", "twinkle", "baubles", "neon"];
/** the number that marks a window in `vLook.w`; 1 to 7 is a vehicle's paint there */
const LOOK_WINDOW = 100;

/**
 * The shared mesh's motion, after begin_vertex: its vertices lie in the world's coordinates with the place and turn of their block beside
 * them (`place`), so they are brought back to the shape's own coordinates, moved by the very lines of `body`, and returned.
 * `vLook`: the block's shade, the glow, 1 for a surface that is not lit, a paint or a lit window.
 */
export const mergedVertex = (): string => `
  int kind = int(look.y * 255.0 + 0.5);
  vLook = vec4(look.x * ${MERGED_TINT.toFixed(1)}, 1.0, look.z, 0.0);
  if (kind == ${MERGED_MOTIONS.indexOf("windows") + 1}) vLook.w = ${LOOK_WINDOW}.0;
  else if (kind == ${MERGED_MOTIONS.indexOf("paint") + 1}) vLook.w = floor(fract(sin(dot(place.xz, vec2(12.9898, 78.233))) * 43758.5453) * 8.0);
  else if (kind > 0 && worldMotion > 0.0) {
    vec2 site = place.xz;
    float turnC = cos(place.w), turnS = sin(place.w);
    vec3 local = position - place.xyz;
    local.xz = vec2(turnC * local.x - turnS * local.z, turnS * local.x + turnC * local.z);
    transformed = local;
    float glow = 1.0;
${MERGED_MOTIONS.map((m, i) => (body(m) ? `    ${i ? "else " : ""}if (kind == ${i + 1}) {${body(m).replace(/\bposition\b/g, "local").replace(/\bvMotionGlow\b/g, "glow")}
    }` : "")).filter(Boolean).join("\n")}
    transformed.xz = vec2(turnC * transformed.x + turnS * transformed.z, turnC * transformed.z - turnS * transformed.x);
    transformed += place.xyz;
    vLook.y = glow;
  }`;
/** the share of a block's shade that one byte holds (`look.x`): shades go a little above 1 */
export const MERGED_TINT = 1.5;
/** its colours, after the picture (map_fragment) */
export const mergedColour = (): string => `
  int paint = int(vLook.w + 0.5);
  ${PAINTS.map((c, i) => `if (paint == ${i + 1}) diffuseColor.rgb = ${c};`).join("\n  ")}
  diffuseColor.rgb *= vLook.x * vLook.y;`;
/** its light, in place of opaque_fragment's: a glowing surface is not lit, a window now and then from inside */
export const mergedLight = (): string => `
  if (vLook.z > 0.5) outgoingLight = diffuseColor.rgb;
  if (worldMotion > 0.0 && vLook.w > ${LOOK_WINDOW / 2}.0) ${WINDOW_LIGHT}`;

/**
 * Adds a motion to a material's shaders (after begin_vertex, in the shape's own coordinates: the cell's bottom at y = 0).
 * `sway`: bends with the height, more at the top, in gusts travelling across the land. `tuft` (a grass tuft, 0.2 high): the same, stronger.
 * `bob`: rolls and pitches about the water line (y 0.85) and rises a little. The others: see `Motion`.
 */
export function motionShader(shader: THREE.WebGLProgramParametersWithUniforms, motion: Motion | "tuft"): void {
  shader.uniforms.worldTime = worldTime;
  shader.uniforms.worldMotion = worldMotion;
  const glows = motion !== "tuft" && GLOWS.has(motion);
  const move = motion === "tuft" ? "" : mover(motion);
  if (motion === "windows") {
    shader.vertexShader =
      "uniform float worldTime;\nuniform float worldMotion;\nvarying vec3 vWinSeed;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vWinSeed = instanceMatrix[3].xyz + normal * 0.31;
        #else
          vWinSeed = normal * 0.31;
        #endif`,
      );
    shader.fragmentShader =
      `uniform float worldTime;\nuniform float worldMotion;\nvarying vec3 vWinSeed;\n${WINDOW_LIT}\n` +
      shader.fragmentShader.replace("#include <opaque_fragment>", `#ifdef USE_MAP\n  if (worldMotion > 0.0) ${WINDOW_LIGHT}\n#endif\n#include <opaque_fragment>`);
    return;
  }
  let vertex = shader.vertexShader.replace(
    "#include <begin_vertex>",
    `#include <begin_vertex>\n  ${glows ? "vMotionGlow = 1.0;" : ""}\n  ${motion === "paint" ? PAINT_PICK : ""}\n  if (worldMotion > 0.0) {${SITE}${body(motion)}\n  }`,
  );
  // the waving cloth's front and back lean with the wave, so the light runs over it
  if (motion === "flag")
    vertex = vertex.replace(
      "#include <beginnormal_vertex>",
      `#include <beginnormal_vertex>
      if (worldMotion > 0.0 && position.y < 0.85 && position.z < -0.38 && abs(objectNormal.z) > 0.5) {${SITE}
        float hang = clamp((0.88 - position.y) / 0.76, 0.0, 1.0);
        float slope = hang * 0.034 * cos(worldTime * 2.3 + dot(site, vec2(0.71, 0.53)) - position.y * 7.0 + position.x * 5.0);
        objectNormal = normalize(objectNormal - objectNormal.z * vec3(slope * 5.0, -slope * 7.0, 0.0));
      }`,
    );
  // a part that turns turns its normals too (lit faces; the glowing ones have none to turn)
  if (move)
    vertex = vertex.replace(
      "#include <beginnormal_vertex>",
      `#include <beginnormal_vertex>\n  if (worldMotion > 0.0) {${SITE}\n    objectNormal = motionMove(objectNormal, position, 0.0, dot(site, vec2(0.71, 0.53)));\n  }`,
    );
  shader.vertexShader = `uniform float worldTime;\nuniform float worldMotion;\n${glows ? "varying float vMotionGlow;\n" : ""}${move ? TURN + move + "\n" : ""}${vertex}`;
  if (!glows) return;
  shader.fragmentShader =
    "uniform float worldTime;\nuniform float worldMotion;\nvarying float vMotionGlow;\n" +
    shader.fragmentShader.replace(
      "#include <map_fragment>",
      motion === "water"
        ? // the water's own colour (a clear spot of the glass picture: its glint stripe and frame repeated over a basin read as stray
          // diagonal lines), with soft ripples running out from the middle and down the streams
          `#ifdef USE_MAP
            diffuseColor *= texture2D(map, vec2(0.75, 0.5));
          #endif
          float ripple = sin(length(vMapUv - 0.5) * 38.0 - worldMotion * worldTime * 3.2);
          diffuseColor.rgb *= vMotionGlow * (1.0 + 0.07 * ripple * worldMotion);`
        : motion === "lava"
        ? // the picture creeps through the molten rock
          `#ifdef USE_MAP
            diffuseColor *= texture2D(map, vMapUv + worldMotion * worldTime * vec2(0.013, 0.021));
          #endif
          diffuseColor.rgb *= vMotionGlow;`
        : motion === "paint"
        ? `#include <map_fragment>
          int paint = int(vMotionGlow + 0.5);
          ${PAINTS.map((c, i) => `if (paint == ${i + 1}) diffuseColor.rgb = ${c};`).join("\n          ")}`
        : motion === "swirl"
        ? // the whirl turns as a whole and winds a little to and fro (the picture is round; outside it one even colour)
          `#ifdef USE_MAP
            vec2 swirlUv = vMapUv - 0.5;
            float swirlA = worldMotion * (-(worldTime * 0.8 + vMotionGlow) - 1.4 * length(swirlUv) * sin(worldTime * 0.5 + vMotionGlow));
            swirlUv = mat2(cos(swirlA), sin(swirlA), -sin(swirlA), cos(swirlA)) * swirlUv + 0.5;
            diffuseColor *= texture2D(map, swirlUv);
          #endif`
        : "#include <map_fragment>\n  diffuseColor.rgb *= vMotionGlow;",
    );
}

let clouds: THREE.DataTexture | null = null;
/** a soft, seamless pattern of clouds (white = a thick cloud), drawn once */
function cloudTexture(): THREE.DataTexture {
  if (clouds) return clouds;
  const n = 128;
  const field = new Float32Array(n * n);
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  // blobs in clumps, each wrapped round the edges so the pattern repeats without a seam
  for (let k = 0; k < 18; k++) {
    const cx = rand() * n, cz = rand() * n;
    for (let j = 0; j < 6; j++) {
      const bx = cx + (rand() - 0.5) * 30, bz = cz + (rand() - 0.5) * 18;
      const r = 6 + rand() * 9;
      const reach = Math.ceil(3 * r);
      for (let dz = -reach; dz <= reach; dz++)
        for (let dx = -reach; dx <= reach; dx++) {
          const x = (((Math.round(bx) + dx) % n) + n) % n, z = (((Math.round(bz) + dz) % n) + n) % n;
          field[z * n + x]! += Math.exp(-(dx * dx + dz * dz) / (2 * r * r));
        }
    }
  }
  // the texture keeps the smooth field; the shader mixes two samples of it at unrelated scales and angles (one repeat would show as the
  // same cloud again and again far out) and cuts the clouds out of the mix: about a third of the sky clouded, its edge soft
  let lo = Infinity, hi = -Infinity;
  for (const v of field) (lo = Math.min(lo, v)), (hi = Math.max(hi, v));
  const data = new Uint8Array(n * n);
  for (let i = 0; i < n * n; i++) data[i] = Math.round((255 * (field[i]! - lo)) / Math.max(1e-6, hi - lo));
  const mix: number[] = [];
  for (let k = 0; k < 20000; k++) mix.push(CLOUD_MIX * data[Math.floor(rand() * n * n)]! / 255 + (1 - CLOUD_MIX) * data[Math.floor(rand() * n * n)]! / 255);
  mix.sort((a, b) => a - b);
  cloudEdges = [mix[Math.floor(mix.length * 0.64)]!, mix[Math.floor(mix.length * 0.86)]!];
  clouds = new THREE.DataTexture(data, n, n, THREE.RedFormat);
  clouds.wrapS = clouds.wrapT = THREE.RepeatWrapping;
  clouds.magFilter = THREE.LinearFilter;
  clouds.minFilter = THREE.LinearMipmapLinearFilter;
  clouds.generateMipmaps = true;
  clouds.needsUpdate = true;
  return clouds;
}

/**
 * Cloud shadows on a lit material: the direct sunlight is taken down under a cloud (the sky's light stays, so a cloud never turns
 * anything grey). Materials without lights (the glowing ones) are left as they are.
 */
export function cloudShader(shader: THREE.WebGLProgramParametersWithUniforms): void {
  if (!shader.fragmentShader.includes("#include <lights_fragment_end>")) return;
  shader.uniforms.cloudMap = { value: cloudTexture() };
  shader.uniforms.cloudStrength = cloudStrength;
  shader.uniforms.cloudDrift = cloudDrift;
  shader.vertexShader = "varying vec2 vCloudXZ;\n" + shader.vertexShader.replace(
    "#include <project_vertex>",
    `#include <project_vertex>
    vec4 cloudAt = vec4(transformed, 1.0);
    #ifdef USE_INSTANCING
      cloudAt = instanceMatrix * cloudAt;
    #endif
    vCloudXZ = (modelMatrix * cloudAt).xz;`,
  );
  shader.fragmentShader = "varying vec2 vCloudXZ;\nuniform sampler2D cloudMap;\nuniform float cloudStrength;\nuniform vec2 cloudDrift;\n" + shader.fragmentShader.replace(
    "#include <lights_fragment_end>",
    `#include <lights_fragment_end>
    if (cloudStrength > 0.0) {
      vec2 cloudA = (vCloudXZ - cloudDrift) / ${CLOUD_SPAN}.0;
      vec2 cloudB = mat2(0.825, -0.565, 0.565, 0.825) * (vCloudXZ - cloudDrift * 0.73) / ${(CLOUD_SPAN * 1.618).toFixed(1)};
      float cloudMix = ${CLOUD_MIX} * texture2D(cloudMap, cloudA).r + ${(1 - CLOUD_MIX).toFixed(2)} * texture2D(cloudMap, cloudB + 0.37).r;
      float cloud = smoothstep(${cloudEdges[0].toFixed(4)}, ${cloudEdges[1].toFixed(4)}, cloudMix);
      reflectedLight.directDiffuse *= 1.0 - cloudStrength * cloud;
      reflectedLight.directSpecular *= 1.0 - cloudStrength * cloud;
    }`,
  );
}

export function disposeSky(): void {
  clouds?.dispose();
  clouds = null;
}

/** the light of the moment the world is opened: always a bright day, a little different with the hour */
export interface Daylight {
  /** the sun's colour and a factor on its strength */
  sun: number;
  sunScale: number;
  /** the sky light's colour (blended into the look's own) and the sky's colour (the background and the haze) */
  skyTint: number;
  background: number;
  /** the sun turned round the vertical, radians (the shadows fall a little differently) */
  turn: number;
}

const MOODS: ReadonlyArray<{ from: number } & Daylight> = [
  // a fresh morning: a pale golden sun from the other side, a clear blue sky
  { from: 5, sun: 0xfff0dc, sunScale: 0.98, skyTint: 0xe2f1ff, background: 0xb3e2f6, turn: -0.42 },
  // midday: the light the world was designed in
  { from: 10.5, sun: 0xfff3dc, sunScale: 1, skyTint: 0xe0f0ff, background: 0xa9dcf2, turn: 0 },
  // afternoon: a warmer sun, a little stronger
  { from: 15, sun: 0xffe6bf, sunScale: 1.03, skyTint: 0xeef0ec, background: 0xa8d8ee, turn: 0.28 },
  // evening and night: a golden hour that lasts (never dark), a soft lavender sky light
  { from: 19, sun: 0xffd9a8, sunScale: 1.04, skyTint: 0xf2e8ff, background: 0xb2d6f0, turn: 0.5 },
];

const mixHex = (a: number, b: number, k: number): number => new THREE.Color(a).lerp(new THREE.Color(b), k).getHex();

/**
 * The light for a local hour (0–24) and a random number (0–1): the mood of the hour, eased into the next one over its last hour, then
 * nudged a little by chance, so two openings at the same hour still differ slightly.
 */
export function daylight(hour: number, chance: number): Daylight {
  const h = ((hour % 24) + 24) % 24;
  // hours before the first mood belong to the night before (5 am is 29 o'clock of the evening's mood)
  const at = (x: number) => (x >= MOODS[0]!.from ? x : x + 24);
  // the mood that started last, not after this hour (the starts are in order)
  let i = 0;
  for (let k = 0; k < MOODS.length; k++) if (at(h) >= MOODS[k]!.from) i = k;
  const now = MOODS[i]!;
  const next = MOODS[(i + 1) % MOODS.length]!;
  const nextFrom = next.from > now.from ? next.from : next.from + 24;
  const k = Math.max(0, Math.min(1, at(h) - (nextFrom - 1)));
  const wobble = (chance - 0.5) * 2;
  return {
    sun: mixHex(mixHex(now.sun, next.sun, k), wobble > 0 ? 0xffe2b0 : 0xfff8ec, Math.abs(wobble) * 0.25),
    sunScale: now.sunScale + (next.sunScale - now.sunScale) * k,
    skyTint: mixHex(now.skyTint, next.skyTint, k),
    background: mixHex(now.background, next.background, k),
    turn: now.turn + (next.turn - now.turn) * k + wobble * 0.12,
  };
}
