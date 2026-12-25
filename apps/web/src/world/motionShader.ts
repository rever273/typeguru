// Motions in the shaders: one material moving its own faces (motionShader), the shared mesh with a motion by vertex (merged...), lit windows.
import * as THREE from "three";
import { BODIES, MOVERS } from "./motionLines";
import type { Motion } from "./motions";
import { worldMotion, worldTime } from "./skyClock";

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
 * 2026-12-23: the motions one shared mesh can carry (mergedParts.ts), by the number its vertices name: swaying plants, and the faces that
 * only change their brightness or colour. Parts that turn or shift, water, smoke and molten rock keep materials of their own.
 */
export const MERGED_MOTIONS: readonly Motion[] = ["sway", "windows", "paint", "flame", "glow", "blink", "stop", "ready", "go", "flicker", "twinkle", "baubles", "neon"];
/** the number that marks a window in `vLook.w`; 1 to 7 is a vehicle's paint there */
const LOOK_WINDOW = 100;

/**
 * The shared mesh's motion, after begin_vertex: its vertices lie in the world's coordinates with the place and turn of their block beside
 * them (`place`), so they are brought back to the shape's own coordinates, moved by the very lines of `BODIES`, and returned.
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
${MERGED_MOTIONS.map((m, i) => (BODIES[m] ? `    ${i ? "else " : ""}if (kind == ${i + 1}) {${BODIES[m].replace(/\bposition\b/g, "local").replace(/\bvMotionGlow\b/g, "glow")}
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

/** the faces whose picture or colour changes too: their fragment part, in place of map_fragment (the other glowing ones only shine) */
const COLOURS: Partial<Record<Motion, string>> = {
  // the water's own colour (a clear spot of the glass picture: its glint stripe and frame repeated over a basin read as stray
  // diagonal lines), with soft ripples running out from the middle and down the streams
  water: `#ifdef USE_MAP
            diffuseColor *= texture2D(map, vec2(0.75, 0.5));
          #endif
          float ripple = sin(length(vMapUv - 0.5) * 38.0 - worldMotion * worldTime * 3.2);
          diffuseColor.rgb *= vMotionGlow * (1.0 + 0.07 * ripple * worldMotion);`,
  // the picture creeps through the molten rock
  lava: `#ifdef USE_MAP
            diffuseColor *= texture2D(map, vMapUv + worldMotion * worldTime * vec2(0.013, 0.021));
          #endif
          diffuseColor.rgb *= vMotionGlow;`,
  paint: `#include <map_fragment>
          int paint = int(vMotionGlow + 0.5);
          ${PAINTS.map((c, i) => `if (paint == ${i + 1}) diffuseColor.rgb = ${c};`).join("\n          ")}`,
  // the whirl turns as a whole and winds a little to and fro (the picture is round; outside it one even colour)
  swirl: `#ifdef USE_MAP
            vec2 swirlUv = vMapUv - 0.5;
            float swirlA = worldMotion * (-(worldTime * 0.8 + vMotionGlow) - 1.4 * length(swirlUv) * sin(worldTime * 0.5 + vMotionGlow));
            swirlUv = mat2(cos(swirlA), sin(swirlA), -sin(swirlA), cos(swirlA)) * swirlUv + 0.5;
            diffuseColor *= texture2D(map, swirlUv);
          #endif`,
};

/**
 * Adds a motion to a material's shaders (after begin_vertex, in the shape's own coordinates: the cell's bottom at y = 0).
 * `sway`: bends with the height, more at the top, in gusts travelling across the land. `tuft` (a grass tuft, 0.2 high): the same, stronger.
 * `bob`: rolls and pitches about the water line (y 0.85) and rises a little. The others: see `Motion`.
 */
export function motionShader(shader: THREE.WebGLProgramParametersWithUniforms, motion: Motion | "tuft"): void {
  shader.uniforms.worldTime = worldTime;
  shader.uniforms.worldMotion = worldMotion;
  const glows = motion !== "tuft" && GLOWS.has(motion);
  const move = motion === "tuft" ? "" : (MOVERS[motion] ?? "");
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
    `#include <begin_vertex>\n  ${glows ? "vMotionGlow = 1.0;" : ""}\n  ${motion === "paint" ? PAINT_PICK : ""}\n  if (worldMotion > 0.0) {${SITE}${BODIES[motion]}\n  }`,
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
      COLOURS[motion] ?? "#include <map_fragment>\n  diffuseColor.rgb *= vMotionGlow;",
    );
}
