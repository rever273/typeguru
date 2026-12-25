import * as THREE from "three";
import { worldTime } from "./skyClock";

export { motionOf, type Motion } from "./motions";
export { MERGED_MOTIONS, MERGED_TINT, mergedColour, mergedLight, mergedVertex, motionShader, WINDOW_LIGHT, WINDOW_LIT } from "./motionShader";
export { worldMotion, worldTime } from "./skyClock";

/**
 * 2026-12-14 (owner): the world breathes a little. Trees, bushes, flowers and grass sway in the wind, boats and buoys rock on the water,
 * cloud shadows drift over the land and the sea, and the light differs a little with the player's time of day (always a bright day).
 * Everything moves in the vertex and fragment shaders of the existing materials: no extra meshes, draw calls or uploads. It moves with the
 * birds' loop (engine ambientStep: the beautiful look, a visible tab, somebody active, no reduced motion); otherwise it simply stands.
 * Here: the clouds and the light of the hour; the motions are in motions.ts, motionLines.ts and motionShader.ts.
 */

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
