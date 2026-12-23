import * as THREE from "three";
import { WORLD } from "@typeguru/core";

/**
 * 2026-12-23 (owner): the map does not pop in by squares, it builds itself: the blocks of a place that has just been loaded appear one by one, the
 * ground first and then upwards, in about a second. It is only how they are drawn: the blocks are there at once for clicks, prices and rules.
 *
 * The map comes from the server in square tiles, and must (one kept answer for everybody), but no square is seen: patches of an uneven outline
 * start one after another, because each block asks for a chunk some way off its own place (`stray`); and the blocks along an edge behind which
 * nothing is loaded yet are not shown before that ground is there: then they come with it.
 */

/** chunks a side the table holds before it repeats (more than are ever loaded) */
const SIDE = 128;
/** how much later than its neighbours a patch may start */
const PATCHES_S = 0.6;
/** then, from the start of a block's patch: the climb, the uneven front, the random part, a block's own appearing */
const CLIMB_S = 0.5;
const FRONT_S = 0.3;
const SCATTER_S = 0.2;
const APPEAR_S = 0.16;
export const GROW_S = PATCHES_S + CLIMB_S + FRONT_S + SCATTER_S + APPEAR_S;
/** the longest the edges on the screen wait while nothing at all comes (the network is gone): then everything there is stands */
export const EDGE_S = 8;
/** how far, in cells, an edge strays from the straight line (less than a chunk: only the chunks round it are asked) */
export const STRAY = 15;
/** levels over which most of the climb happens */
const CLIMB_LEVELS = 12;
/** a chunk is shown after this long even if its meshes are still being built */
const LATEST_S = 3;
/** a time in the far future: not loaded, or not shown yet */
const UNBORN = 1e9;

const growTime = { value: 0 };
/** 1 while a chunk somewhere is appearing (a picture taken off the screen sets it to 0 for itself) */
export const growing = { value: 0 };
const growTable = { value: null as THREE.DataTexture | null };

/** the place of a chunk in the table */
const slot = (cx: number, cz: number): number => (((cz % SIDE) + SIDE) % SIDE) * SIDE + (((cx % SIDE) + SIDE) % SIDE);
/** a stable number of a chunk in [0, 1) */
const ownNumber = (cx: number, cz: number): number => {
  const v = Math.sin(cx * 127.1 + cz * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

export class Growth {
  /**
   * by chunk: when its patch starts (never, while it is not loaded); since when its blocks can be drawn; the latest start among it and the
   * chunks round it (after that nothing of it is still coming)
   */
  private readonly times = new Float32Array(SIDE * SIDE * 4).map((_, i) => (i % 4 === 0 || i % 4 === 2 ? UNBORN : 0));
  private readonly table: THREE.DataTexture;
  /** loaded chunks not shown yet, with the time they came */
  private readonly unborn = new Map<string, { cx: number; cz: number; since: number }>();
  private lastBirth = -Infinity;
  /** since when edges are on the screen, and when ground last came */
  private edgesSince = -Infinity;
  private edges = false;
  private lastChange = -Infinity;

  constructor() {
    this.table = new THREE.DataTexture(this.times, SIDE, SIDE, THREE.RGBAFormat, THREE.FloatType);
    this.table.needsUpdate = true;
    growTable.value = this.table;
    growTime.value = growing.value = 0;
  }

  private set(cx: number, cz: number, start: number, from: number): void {
    const at = slot(cx, cz) * 4;
    if (this.times[at] === start && this.times[at + 1] === from) return;
    this.times[at] = start;
    this.times[at + 1] = from;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) this.times[slot(cx + dx, cz + dz) * 4 + 2] = this.latestRound(cx + dx, cz + dz);
    this.table.needsUpdate = true;
  }

  /** a chunk with blocks was loaded: nothing of it is drawn until its meshes are there */
  arrive(cx: number, cz: number, now: number): void {
    this.unborn.set(`${cx}:${cz}`, { cx, cz, since: now });
    this.set(cx, cz, UNBORN, UNBORN);
  }
  /** a loaded chunk that needs no show: the sea, the simple look, a tile this browser kept */
  settle(cx: number, cz: number): void {
    this.unborn.delete(`${cx}:${cz}`);
    this.set(cx, cz, 0, 0);
  }
  /** a chunk that is no longer loaded: its neighbours to come wait for it again */
  forget(cx: number, cz: number): void {
    this.unborn.delete(`${cx}:${cz}`);
    this.set(cx, cz, UNBORN, 0);
  }
  /** everything stands from now on */
  settleAll(): void {
    this.unborn.clear();
    this.times.fill(0);
    this.table.needsUpdate = true;
    this.lastBirth = -Infinity;
    this.edges = false;
    growing.value = 0;
  }

  /** the view or the loaded ground changed: whether ground is missing on the screen or within STRAY of it */
  look(now: number, edges: boolean): void {
    if (edges && !this.edges) this.edgesSince = now;
    this.edges = edges;
  }

  /** before a frame: chunks whose meshes are built are born now (seconds of any clock that starts above 0); true while something still grows */
  step(now: number, built: (cx: number, cz: number) => boolean): boolean {
    for (const [key, { cx, cz, since }] of this.unborn) {
      if (!built(cx, cz) && now - since < LATEST_S) continue;
      this.unborn.delete(key);
      this.set(cx, cz, now + PATCHES_S * ownNumber(cx, cz), now);
      this.lastBirth = this.lastChange = now;
    }
    growTime.value = now;
    const active = this.waiting || this.rising(now) || (this.edges && now - Math.max(this.edgesSince, this.lastChange) < EDGE_S);
    growing.value = active ? 1 : 0;
    return active;
  }
  private latestRound(cx: number, cz: number): number {
    let latest = 0;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) latest = Math.max(latest, this.times[slot(cx + dx, cz + dz) * 4]!);
    return latest;
  }
  /** most of the blocks are still coming (not only those of an open edge) */
  rising(now: number): boolean {
    return now - this.lastBirth < GROW_S;
  }
  /** chunks are loaded that are not shown yet */
  get waiting(): boolean {
    return this.unborn.size > 0;
  }

  dispose(): void {
    for (const m of depths.values()) m.dispose();
    depths.clear();
    this.table.dispose();
    if (growTable.value === this.table) growTable.value = null;
  }
}

/** when a block stands, from 0 (not there) to 1; the same rule for blocks and for the far view's columns */
const GROWN = `
uniform float growTime;
uniform float growing;
uniform highp sampler2D growTable;
float growHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float growNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(growHash(i), growHash(i + vec2(1.0, 0.0)), f.x), mix(growHash(i + vec2(0.0, 1.0)), growHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
vec3 growTimes(vec2 cell) { return texelFetch(growTable, ivec2(mod(floor(cell / ${WORLD.chunk.toFixed(1)}), ${SIDE}.0)), 0).rgb; }
float grownAt(vec3 cell) {
  vec3 here = growTimes(cell.xz);
  if (growTime - here.b > ${GROW_S.toFixed(3)}) return 1.0;
  // large bays and small teeth: where the edges of the squares go
  vec2 stray = 0.7 * vec2(growNoise(cell.xz / 11.0), growNoise(cell.xz / 11.0 + 57.3)) + 0.3 * vec2(growNoise(cell.xz / 3.7 + 19.1), growNoise(cell.xz / 3.7 + 83.9));
  stray = 2.0 * stray - 1.0;
  stray = sign(stray) * sqrt(abs(stray)) * ${STRAY.toFixed(1)};
  // both ways, so that an edge draws back whichever side the ground is missing on
  float start = max(here.g, max(growTimes(cell.xz + stray).r, growTimes(cell.xz - stray).r));
  float wait = ${CLIMB_S.toFixed(3)} * (1.0 - exp(-cell.y / ${CLIMB_LEVELS.toFixed(1)})) + ${FRONT_S.toFixed(3)} * growNoise(cell.xz / 5.0 + 31.7)
    + ${SCATTER_S.toFixed(3)} * fract(sin(dot(cell, vec3(12.9898, 37.719, 78.233))) * 43758.5453);
  return clamp((growTime - start - wait) / ${APPEAR_S.toFixed(3)}, 0.0, 1.0);
}`;
function uniforms(shader: THREE.WebGLProgramParametersWithUniforms): void {
  shader.uniforms.growTime = growTime;
  shader.uniforms.growing = growing;
  shader.uniforms.growTable = growTable;
}

/**
 * For the materials of blocks: a block swells out of its middle. `site`: how the shader knows a vertex's block: an instance by its matrix, a
 * piece of a region's joined mesh by its `place` (mergedParts.ts). A single mesh (a picture of the palette, a block that plays) is left alone.
 */
export function growBlocks(shader: THREE.WebGLProgramParametersWithUniforms, site: "instance" | "place" = "instance"): void {
  uniforms(shader);
  const swell = (place: string, middle: string) => `
    if (growing > 0.5) {
      float grown = grownAt(floor((modelMatrix * vec4(${place}, 1.0)).xyz + vec3(0.5, 0.01, 0.5)));
      grown = grown * (2.0 - grown);
      transformed = ${middle} + (transformed - ${middle}) * grown;
    }`;
  shader.vertexShader = `${GROWN}\n${shader.vertexShader.replace(
    "#include <project_vertex>",
    `${site === "place" ? swell("place.xyz", "(place.xyz + vec3(0.0, 0.5, 0.0))") : `#ifdef USE_INSTANCING${swell("instanceMatrix[3].xyz", "vec3(0.0, 0.5, 0.0)")}\n#endif`}
    #include <project_vertex>`,
  )}`;
}

/** for the far view's columns (overview.ts), whose faces run over many blocks: a block's part of a face is there or not */
export function growColumns(shader: THREE.WebGLProgramParametersWithUniforms): void {
  uniforms(shader);
  shader.vertexShader = `varying vec3 vGrowAt;\n${shader.vertexShader.replace(
    "#include <project_vertex>",
    // a little inside the block the face belongs to
    "vGrowAt = (modelMatrix * vec4(transformed, 1.0)).xyz - normal * 0.05 + vec3(0.5, 0.0, 0.5);\n#include <project_vertex>",
  )}`;
  shader.fragmentShader = `varying vec3 vGrowAt;\n${GROWN}\n${shader.fragmentShader.replace(
    "#include <clipping_planes_fragment>",
    "#include <clipping_planes_fragment>\nif (growing > 0.5 && grownAt(floor(vGrowAt)) < 0.5) discard;",
  )}`;
}

const depths = new Map<string, THREE.MeshDepthMaterial>();
/** what the sun's shadow map draws a mesh with: only the blocks that stand throw a shadow (it is drawn again when the last of them do) */
export function growDepth(kind: "instance" | "place" | "columns"): THREE.MeshDepthMaterial {
  let m = depths.get(kind);
  if (!m) {
    m = new THREE.MeshDepthMaterial();
    m.customProgramCacheKey = () => `grow|${kind}`;
    m.onBeforeCompile = (shader) => {
      if (kind === "columns") growColumns(shader);
      else {
        growBlocks(shader, kind);
        if (kind === "place") shader.vertexShader = `attribute vec4 place;\n${shader.vertexShader}`;
      }
    };
    depths.set(kind, m);
  }
  return m;
}
