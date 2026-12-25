// The lines of shader code of every motion (motions.ts): what it does to a vertex and to the glow of a face.
import type { Motion } from "./motions";

/**
 * `motionMove(v, p, w, ph)`: where the motion takes `v` (a point when `w` = 1, a direction when 0) of the vertex at `p`; `ph` the phase
 * of the instance. Only the parts that turn or shift as a whole move directions too (their normals turn with them).
 */
export const MOVERS: Partial<Record<Motion, string>> = {
  // the sails, the spars and the hub at the windmill's front (+z), round the hub's axis; not the axle's back, the door or the tower
  sails: `
      bool motionPart(vec3 p) { return p.z > 0.3 && p.y > 0.22 && abs(p.z - 0.34) > 0.003; }
      vec3 motionMove(vec3 v, vec3 p, float w, float ph) {
        if (!motionPart(p)) return v;
        return motionTurn(v, vec3(0.0, 0.64, 0.36), vec3(0.0, 0.0, 1.0), -(worldTime * 0.9 + ph), w);
      }`,
  wheel: `
      vec3 motionMove(vec3 v, vec3 p, float w, float ph) {
        return motionTurn(v, vec3(0.0, 0.52, 0.0), vec3(0.0, 0.0, 1.0), worldTime * 0.25 + ph, w);
      }`,
  // each cabin (and its roof, but not the axle or the A-frames) follows its point on the rim and stays upright
  cabins: `
      vec3 motionMove(vec3 v, vec3 p, float w, float ph) {
        if (abs(p.z) > 0.1) return v;
        vec2 d = p.xy - vec2(0.0, 0.52) + vec2(0.0, 0.05);
        if (length(d) < 0.2) return v;
        float a = floor(atan(d.y, d.x) / 0.785398 + 0.5) * 0.785398;
        vec3 rim = vec3(0.4 * cos(a), 0.52 + 0.4 * sin(a), 0.0);
        vec3 moved = motionTurn(rim, vec3(0.0, 0.52, 0.0), vec3(0.0, 0.0, 1.0), worldTime * 0.25 + ph, 1.0);
        return v + (moved - rim) * w;
      }`,
  // the fan blades and hub in front of the box (z > -0.195), round the hub at (0.12, 0.7)
  fan: `
      vec3 motionMove(vec3 v, vec3 p, float w, float ph) {
        if (p.z < -0.195 || length(p.xy - vec2(0.12, 0.7)) > 0.125) return v;
        return motionTurn(v, vec3(0.12, 0.7, 0.0), vec3(0.0, 0.0, 1.0), worldTime * 7.0 + ph, w);
      }`,
  // the globe's axis leans with its rod (turned 0.4 about z)
  spin: `
      vec3 motionMove(vec3 v, vec3 p, float w, float ph) {
        return motionTurn(v, vec3(0.0, 0.56, 0.0), vec3(-0.389418, 0.921061, 0.0), worldTime * 0.45 + ph, w);
      }`,
};

const ROCK = `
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
const bends = (from: string, bend: string): string => `
      float gust = 0.6 + 0.4 * sin(worldTime * 0.41 - dot(site, vec2(0.045, 0.031)));
      float h = max(transformed.y - ${from}, 0.0);
      float bend = worldMotion * gust * ${bend};
      transformed.x += bend * sin(worldTime * 1.7 + site.x * 0.37 + site.y * 0.23);
      transformed.z += bend * 0.6 * sin(worldTime * 1.3 + site.x * 0.21 - site.y * 0.33);`;
/** a ten-second round: green, a second of amber, red; each crossing at its own point of the round */
const trafficLamp = (lit: string): string => `
      float u = fract(worldTime * 0.1 + fract(dot(site, vec2(0.371, 0.529))));
      vMotionGlow = 0.3 + 0.72 * ${lit};`;
/** the parts that turn or shift: sails, wheel, cabins, spin, fan (MOVERS) */
const TURNS = `
      float ph = dot(site, vec2(0.71, 0.53));
      transformed = motionMove(transformed, position, 1.0, ph);`;

/** the vertex body of a motion: changes `transformed` (and for the glowing faces `vMotionGlow`) inside `if (worldMotion > 0.0)` */
export const BODIES: Readonly<Record<Motion | "tuft", string>> = {
  bob: ROCK,
  sway: bends("0.12", "(0.012 * h + 0.026 * h * h)"),
  tuft: bends("0.0", "h * 0.3"),
  go: trafficLamp("step(u, 0.42)"),
  ready: trafficLamp("step(0.42, u) * step(u, 0.52)"),
  stop: trafficLamp("step(0.52, u)"),
  sails: TURNS,
  wheel: TURNS,
  cabins: TURNS,
  spin: TURNS,
  fan: TURNS,
  // the tongues (from y 0.66 up) stretch and narrow in a quick uneven flicker and lean more towards their tips; taller is brighter
  flame: `
      float ph = dot(site, vec2(0.71, 0.53));
      float t = worldTime;
      float f = 0.5 * sin(t * 9.0 + ph) + 0.33 * sin(t * 13.7 + ph * 1.9 + transformed.x * 9.0) + 0.17 * sin(t * 23.0 + ph * 0.7);
      float k = max(transformed.y - 0.66, 0.0);
      float lean = k * k * 0.32;
      transformed.xz *= 1.0 - 0.09 * f * min(k * 4.0, 1.0);
      transformed.y = 0.66 + k * (1.0 + 0.15 * f);
      transformed.x += lean * sin(t * 3.1 + ph + transformed.z * 7.0);
      transformed.z += lean * 0.8 * sin(t * 2.6 + ph * 1.3 + transformed.x * 7.0);
      vMotionGlow = 1.0 + 0.1 * f;`,
  // three rings rise one after another from the pad to the top, growing out of nothing and fading away; the pad breathes, the orbs bob
  rings: `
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
      } else vMotionGlow = 1.0 + 0.12 * sin(worldTime * 2.2 + ph);`,
  // a slow breath and a shimmer climbing the crystal
  glow: `
      float ph = dot(site, vec2(0.71, 0.53));
      vMotionGlow = 0.98 + 0.1 * sin(worldTime * 1.5 + ph) + 0.06 * sin(worldTime * 3.2 - transformed.y * 9.0 + ph);`,
  blink: `
      float ph = dot(site, vec2(0.71, 0.53));
      vMotionGlow = 0.6 + 0.55 * pow(max(sin(worldTime * 2.4 + ph), 0.0), 6.0);`,
  swirl: `
      vMotionGlow = dot(site, vec2(0.71, 0.53));`,
  // the cloth hangs from its rod (y 0.88) in front of the wall (z -0.44 to -0.415): waves run down and across it, more towards its
  // tails, and it swings a little; the rod and the brackets stay
  flag: `
      float ph = dot(site, vec2(0.71, 0.53));
      vec3 p = transformed;
      if (p.y < 0.85 && p.z < -0.38) {
        float hang = clamp((0.88 - p.y) / 0.76, 0.0, 1.0);
        float arg = worldTime * 2.3 + ph - p.y * 7.0 + p.x * 5.0;
        transformed.z += hang * (0.012 + 0.034 * sin(arg));
        transformed.x += hang * hang * 0.035 * sin(worldTime * 0.9 + ph);
      }`,
  windows: "",
  // the jet on top springs up and down; the water shimmers (its picture runs down the streams and over the basins: the fragment part)
  water: `
      float ph = dot(site, vec2(0.71, 0.53));
      if (transformed.y > 0.69 && length(transformed.xz) < 0.07) transformed.y = 0.69 + (transformed.y - 0.69) * (1.0 + 0.22 * sin(worldTime * 4.3 + ph));
      vMotionGlow = 1.0 + 0.07 * sin(worldTime * 2.6 + ph + transformed.y * 6.0);`,
  // four puffs (built tiny inside the cap, their number in uv.x - 10) rise from the chimney, grow, drift and are gone; without
  // motion they stay unseen inside the cap
  smoke: `
      if (uv.x > 9.5) {
        float ph = dot(site, vec2(0.71, 0.53));
        float k = uv.x - 10.0;
        float u = fract(worldTime * 0.18 + k / 4.0 + ph * 0.13);
        float s = (0.1 + 0.2 * u) * smoothstep(0.0, 0.12, u) * (1.0 - smoothstep(0.65, 1.0, u));
        vec3 c = vec3(0.05 * sin(k * 2.1 + ph) + u * u * 0.3, 1.02 + u * 0.95, 0.05 * cos(k * 1.7 + ph) + u * 0.12 * sin(worldTime * 0.3 + ph));
        transformed = c + (position - vec3(0.0, 0.93, 0.0)) * 100.0 * s;
      }`,
  // the canvas lifts a little in the wind, more towards its front edge and its hanging hem
  awning: `
      float ph = dot(site, vec2(0.71, 0.53));
      vec3 p = transformed;
      if (p.y > 0.5) {
        float k = clamp((p.z + 0.5) / 0.55, 0.0, 1.0);
        float hem = smoothstep(0.66, 0.56, p.y);
        float wave = sin(worldTime * 2.1 + ph + p.x * 6.0);
        transformed.y += k * k * 0.012 * wave;
        transformed.z += hem * 0.018 * (0.5 + 0.5 * wave);
      }`,
  // the sails fill and slacken (their belly, x 0.105), then rock with the boat
  sail: `
      {
        float ph0 = dot(site, vec2(0.71, 0.53));
        transformed.x *= 1.0 + 0.35 * sin(worldTime * 0.8 + ph0);
      }
      ${ROCK}`,
  // a lamp's light lives a little, and now and then it dips for a moment
  flicker: `
      float ph = dot(site, vec2(0.71, 0.53));
      float dip = step(0.992, fract(sin(floor(worldTime * 4.0 + ph * 3.0) * 12.9898 + ph) * 43758.5453));
      vMotionGlow = 1.0 + 0.03 * sin(worldTime * 7.3 + ph) + 0.02 * sin(worldTime * 12.1 + ph * 2.0) - 0.3 * dip;`,
  // each bulb of the string (x -0.375 + k 0.15) in its own slow beat
  twinkle: `
      float ph = dot(site, vec2(0.71, 0.53));
      float bulb = floor((position.x + 0.45) / 0.15);
      vMotionGlow = 0.7 + 0.4 * (0.5 + 0.5 * sin(worldTime * 2.2 + bulb * 2.4 + ph));`,
  // the tree's baubles (five a tier, the tier by height) shine in turn; the star breathes
  baubles: `
      float ph = dot(site, vec2(0.71, 0.53));
      float bulb = 0.0;
      if (position.y < 0.8) {
        float tier = floor((position.y - 0.1) / 0.21);
        bulb = tier * 5.0 + mod(floor((atan(position.z, position.x) - tier * 0.6) / 1.256637 + 0.5) + 5.0, 5.0);
      }
      vMotionGlow = 0.75 + 0.35 * (0.5 + 0.5 * sin(worldTime * 1.8 + bulb * 2.1 + ph));`,
  // neon burns steadily and now and then dims a little for a moment: a soft, slow waver, not a flash (whole glowing cubes use it too)
  neon: `
      float ph = dot(site, vec2(0.71, 0.53));
      float u = fract(worldTime * 0.03 + fract(ph * 0.37));
      vMotionGlow = 1.0 - 0.12 * smoothstep(0.0, 0.01, u) * (1.0 - smoothstep(0.03, 0.04, u)) * (0.5 + 0.5 * sin(worldTime * 5.0 + ph));`,
  // molten rock breathes slowly (its picture creeps: the fragment part)
  lava: `
      float ph = dot(site, vec2(0.71, 0.53));
      vMotionGlow = 1.0 + 0.08 * sin(worldTime * 0.9 + ph + transformed.x * 2.0 + transformed.z * 1.3);`,
  paint: "",
  // a flag on a pole (x from 0.025 out to 0.525, y 0.55 to 0.95): waves run out along it, larger towards its free edge
  pennant: `
      float ph = dot(site, vec2(0.71, 0.53));
      float k = clamp((transformed.x - 0.025) / 0.5, 0.0, 1.0);
      transformed.z += k * 0.06 * sin(worldTime * 4.2 + ph - transformed.x * 9.0);
      transformed.y -= k * k * 0.03 * (0.6 + 0.4 * sin(worldTime * 1.7 + ph));`,
};
