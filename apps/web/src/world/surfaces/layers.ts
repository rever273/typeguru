// Every solid cube of a region in one mesh, and the plain surfaces of other shapes: the surfaces as layers of one array texture.
import * as THREE from "three";
import { BLOCK_TYPES, type Face } from "@typeguru/core";
import { LayerRoom } from "../layerRoom";
import { mergedColour, mergedLight, mergedVertex, WINDOW_LIGHT, WINDOW_LIT, worldMotion, worldTime } from "../sky";
import { SIZE } from "./brush";
import { faceMaterial, fadeShader, plainShader, skyCornersShader, surfaceDetail } from "./materials";
import { bumpTexture, faceKey, faceTexture } from "./pictures";

/**
 * A region's solid cubes of every type are drawn by one mesh with one material (one draw call instead of one per type and surface).
 * Each instance names the layers of its top and side surfaces (`surface`); the layers hold the very pictures and reliefs the surface's
 * own material uses, so the look does not change. Surfaces drawn another way (glowing, glass, rock fields, any surface whose material
 * changes its shader) keep their own meshes: see `layeredSurface`.
 */
const LAYER = SIZE * 2;
const BUMP = SIZE;
const layers = new Map<string, number>();
const layerFaces: Face[] = [];
/** the surfaces a cube may ask for (its top and sides, and the earth of buried turf) */
let cubeKeys: Set<string> | null = null;
function cubeSurfaces(): ReadonlySet<string> {
  if (!cubeKeys) {
    cubeKeys = new Set();
    for (const t of BLOCK_TYPES) {
      if (t.shape !== "cube") continue;
      const turf = t.faces[1]?.p === "grassSide" ? [{ p: "dirt" as const, c: t.faces[1].c }] : [];
      for (const face of [t.faces[0], t.faces[1], ...turf]) if (face && layeredSurface(face)) cubeKeys.add(faceKey(face));
    }
  }
  return cubeKeys;
}
const room = new LayerRoom(cubeSurfaces);
/** the graphics card's MAX_ARRAY_TEXTURE_LAYERS */
export function setLayerLimit(max: number): void {
  room.max = max;
}
const surfaceMaps = { value: null as THREE.DataArrayTexture | null };
const surfaceBumps = { value: null as THREE.DataArrayTexture | null };
/** the layers holding a window picture (-1: none); a window beyond the first eight simply stays unlit */
const windowLayers = { value: [-1, -1, -1, -1, -1, -1, -1, -1] };
/** layers whose relief is in surfaceBumps (reliefs are drawn only for the beautiful look) */
const bumpDone = new Set<number>();
/** arrays not yet sent to the graphics card: sent whole, not layer by layer */
const fresh = new WeakSet<THREE.Texture>();
let cubes: THREE.MeshLambertMaterial | null = null;
/** 2026-12-22: the same for the plain surfaces of every other shape (layers per vertex); [1] with the darkened corners (floors) */
const shapeLayers: [THREE.MeshLambertMaterial | null, THREE.MeshLambertMaterial | null] = [null, null];
/** 2026-12-23: and for the pieces of different shapes joined in one mesh (mergedParts.ts) */
let merged: THREE.MeshLambertMaterial | null = null;
let blankTexture: THREE.DataTexture | null = null;

/** a white pixel: switches the material's map and relief code on; the pictures come from the arrays */
function blank(): THREE.DataTexture {
  if (!blankTexture) {
    blankTexture = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    blankTexture.needsUpdate = true;
  }
  return blankTexture;
}

/** whether a surface can be a layer: drawn by a plain lit, opaque material at the usual picture size, without a shader of its own */
export function layeredSurface(face: Face): boolean {
  // 2026-12-19: molten rock creeps and breathes in its own material (sky.ts lava), so it is never a layer
  if (face.p === "lava") return false;
  const m = faceMaterial(face);
  return (
    m instanceof THREE.MeshLambertMaterial &&
    !m.transparent &&
    plainShader.has(m) &&
    (m.map?.image as HTMLCanvasElement | undefined)?.width === LAYER
  );
}

/**
 * whether a surface can be a layer of the joined mesh (mergedParts.ts), whose material can also leave a surface unlit: a plain lit one, or a
 * glowing one with nothing but its picture
 */
export function mergedSurface(face: Face): "lit" | "unlit" | null {
  if (layeredSurface(face)) return "lit";
  if (face.p === "lava" || face.p === "portal") return null;
  const m = faceMaterial(face);
  return m instanceof THREE.MeshBasicMaterial && !m.transparent && plainShader.has(m) && (m.map?.image as HTMLCanvasElement | undefined)?.width === LAYER ? "unlit" : null;
}

function arrayTexture(size: number, depth: number, colour: boolean, from: THREE.DataArrayTexture | null): THREE.DataArrayTexture {
  const channels = colour ? 4 : 1;
  const data = new Uint8Array(size * size * channels * depth);
  if (from) data.set(from.image.data as Uint8Array);
  const t = new THREE.DataArrayTexture(data, size, size, depth);
  t.format = colour ? THREE.RGBAFormat : THREE.RedFormat;
  if (colour) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = colour ? 4 : 1;
  t.needsUpdate = true;
  fresh.add(t);
  t.onUpdate = () => fresh.delete(t);
  from?.dispose();
  return t;
}

/** copies a canvas into a layer, bottom row first (as a canvas texture is turned for three.js) */
function copyLayer(target: THREE.DataArrayTexture, layer: number, canvas: HTMLCanvasElement, channels: number): void {
  const size = target.image.width;
  const pixels = canvas.getContext("2d")!.getImageData(0, 0, size, size).data;
  const data = target.image.data as Uint8Array;
  const base = layer * size * size * channels;
  for (let row = 0; row < size; row++) {
    const from = (size - 1 - row) * size * 4;
    const to = base + row * size * channels;
    if (channels === 4) data.set(pixels.subarray(from, from + size * 4), to);
    else for (let x = 0; x < size; x++) data[to + x] = pixels[from + x * 4]!;
  }
  if (!fresh.has(target)) target.addLayerUpdate(layer);
  target.needsUpdate = true;
}

function writeBump(layer: number): void {
  if (bumpDone.has(layer) || !surfaceBumps.value) return;
  copyLayer(surfaceBumps.value, layer, bumpTexture(layerFaces[layer]!).image as HTMLCanvasElement, 1);
  bumpDone.add(layer);
}

/** the layer of a surface in the arrays (added on first use; the arrays grow by doubling) */
export function surfaceLayer(face: Face): number {
  const key = faceKey(face);
  let layer = layers.get(key);
  if (layer !== undefined) return layer;
  if (!room.take(key)) return -1;
  layer = layerFaces.length;
  layers.set(key, layer);
  layerFaces.push(face);
  // 2026-12-14: the window layers light up now and then (see cubeMaterial)
  if (face.p === "window" && cubeSurfaces().has(key)) {
    const free = windowLayers.value.indexOf(-1);
    if (free >= 0) windowLayers.value[free] = layer;
  }
  const depth = surfaceMaps.value?.image.depth ?? 0;
  if (layer >= depth) {
    const grown = Math.min(room.max, Math.max(32, depth * 2));
    surfaceMaps.value = arrayTexture(LAYER, grown, true, surfaceMaps.value);
    surfaceBumps.value = arrayTexture(BUMP, grown, false, surfaceBumps.value);
  }
  copyLayer(surfaceMaps.value!, layer, faceTexture(face).image as HTMLCanvasElement, 4);
  if (surfaceDetail.on) writeBump(layer);
  return layer;
}

/** the material of the region cube meshes; their geometry carries `surface` (top layer, side layer; +0.5: a turf side, held at its edges) */
export function cubeMaterial(): THREE.MeshLambertMaterial {
  return (cubes ??= layeredMaterial("cube", true));
}

/**
 * 2026-12-22: one material for the plain surfaces of all other shapes: each vertex of their geometry names its layer (`surfaceLayer`, see
 * engine.ts layeredParts). A mesh then draws those surfaces in one call, and the renderer changes material far less often: at a middle zoom
 * several hundred meshes are in view. `corners`: floors, which darken their corners like solid cubes.
 */
export function shapeMaterial(corners: boolean): THREE.MeshLambertMaterial {
  return (shapeLayers[corners ? 1 : 0] ??= layeredMaterial("shape", corners));
}

/** 2026-12-23: the material of the joined meshes (mergedParts.ts): layer, shade, motion and glow by vertex */
export function mergedMaterial(): THREE.MeshLambertMaterial {
  return (merged ??= layeredMaterial("merged", false));
}

/** what each kind's geometry carries, and how the shader reads its layer (+0.5 or a flag: a turf side) */
const LAYER_INPUT = {
  cube: { attributes: "attribute vec2 surface;", layer: "float pick = normal.y > 0.5 ? surface.x : surface.y; vLayer = floor(pick + 0.01); vHeld = pick - vLayer > 0.25 ? 1.0 : 0.0;" },
  shape: { attributes: "attribute float surfaceLayer;", layer: "vLayer = floor(surfaceLayer + 0.01); vHeld = surfaceLayer - vLayer > 0.25 ? 1.0 : 0.0;" },
  merged: { attributes: "attribute vec2 layerOf;\nattribute vec4 place;\nattribute vec4 look;\nuniform float worldTime;\nuniform float worldMotion;\nvarying vec4 vLook;", layer: "vLayer = layerOf.x; vHeld = layerOf.y; vWinSeed += place.xyz;" },
} as const;

function layeredMaterial(kind: keyof typeof LAYER_INPUT, corners: boolean): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ map: blank() });
  m.bumpMap = surfaceDetail.on ? blank() : null;
  m.bumpScale = 2.2;
  m.shadowSide = THREE.FrontSide;
  m.customProgramCacheKey = () => `surfaceLayers|${kind}|${corners}|${surfaceDetail.on}|fade|clouds|windows`;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.surfaceMaps = surfaceMaps;
    shader.uniforms.surfaceBumps = surfaceBumps;
    shader.uniforms.worldTime = worldTime;
    shader.uniforms.worldMotion = worldMotion;
    shader.uniforms.windowLayers = windowLayers;
    shader.vertexShader =
      `${LAYER_INPUT[kind].attributes}\n` + "flat varying float vLayer;\nflat varying float vHeld;\nflat varying vec3 vWinSeed;\n" +
      shader.vertexShader.replace(
        "#include <uv_vertex>",
        `#include <uv_vertex>
        #ifdef USE_INSTANCING
          vWinSeed = instanceMatrix[3].xyz + normal * 0.31;
        #else
          vWinSeed = normal * 0.31;
        #endif
        // a cube: tops (the shape's own up) take the first layer, every other face the second
        ${LAYER_INPUT[kind].layer}`,
      );
    if (kind === "merged") shader.vertexShader = shader.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>\n${mergedVertex()}`);
    // a turf side is held at its top and bottom edges like its own picture (clamped there, repeated elsewhere)
    const held = (size: number) => `vec2 heldUv${size}(vec2 uv) { if (vHeld > 0.5) uv.y = clamp(uv.y, ${(0.5 / size).toFixed(6)}, ${(1 - 0.5 / size).toFixed(6)}); return uv; }`;
    shader.fragmentShader =
      `uniform highp sampler2DArray surfaceMaps;\nuniform highp sampler2DArray surfaceBumps;\nflat varying float vLayer;\nflat varying float vHeld;\n${held(LAYER)}\n${held(BUMP)}\n` +
      `uniform float worldTime;\nuniform float worldMotion;\nuniform float windowLayers[8];\nflat varying vec3 vWinSeed;\n${kind === "merged" ? "varying vec4 vLook;\n" : ""}${WINDOW_LIT}\n` +
      shader.fragmentShader
        .replace("#include <map_fragment>", `diffuseColor *= texture(surfaceMaps, vec3(heldUv${LAYER}(vMapUv), vLayer));${kind === "merged" ? mergedColour() : ""}`)
        .replace(
          "#include <opaque_fragment>",
          kind === "merged" ? `${mergedLight()}\n#include <opaque_fragment>` : `if (worldMotion > 0.0) {
            bool isWindow = false;
            for (int i = 0; i < 8; i++) isWindow = isWindow || abs(windowLayers[i] - vLayer) < 0.5;
            if (isWindow) ${WINDOW_LIGHT}
          }
          #include <opaque_fragment>`,
        )
        .replace(
          "#include <bumpmap_pars_fragment>",
          THREE.ShaderChunk.bumpmap_pars_fragment
            .replace("uniform sampler2D bumpMap;", "")
            .replace(/texture2D\( bumpMap, ([^)]*?) \)/g, `texture(surfaceBumps, vec3(heldUv${BUMP}($1), vLayer))`),
        );
    if (surfaceDetail.on && corners) skyCornersShader(shader);
  };
  const prepare = m.onBeforeCompile;
  m.onBeforeCompile = function (shader, renderer) {
    prepare.call(this, shader, renderer);
    fadeShader(shader, kind === "merged" ? "place" : undefined);
  };
  return m;
}

/** after a change of `surfaceDetail` */
export function refreshLayers(): void {
  const arrays = [cubes, ...shapeLayers, merged].filter((m) => m !== null);
  if (arrays.length && surfaceDetail.on) for (let i = 0; i < layerFaces.length; i++) writeBump(i);
  for (const m of arrays) {
    m.bumpMap = surfaceDetail.on ? blank() : null;
    m.needsUpdate = true;
  }
}

export function disposeLayers(): void {
  cubes?.dispose();
  cubes = null;
  for (const m of shapeLayers) m?.dispose();
  shapeLayers.fill(null);
  merged?.dispose();
  merged = null;
  surfaceMaps.value?.dispose();
  surfaceBumps.value?.dispose();
  surfaceMaps.value = surfaceBumps.value = null;
  blankTexture?.dispose();
  blankTexture = null;
  layers.clear();
  layerFaces.length = 0;
  room.clear();
  // the layer numbers start again: an old window number would light whatever surface takes it next (grass, roofs)
  windowLayers.value.fill(-1);
  bumpDone.clear();
}
