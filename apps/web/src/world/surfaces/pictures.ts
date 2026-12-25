// The pictures of surfaces as textures, drawn once each (paint.ts), and their reliefs.
import * as THREE from "three";
import type { Face } from "@typeguru/core";
import { SIZE, rngOf, withoutBevel } from "./brush";
import { paintSurface, paintWater } from "./paint";

const textures = new Map<string, THREE.CanvasTexture>();
export const faceKey = (face: Face): string => `${face.p}|${face.c}|${face.a ?? ""}`;

/**
 * the relief of a surface: its picture without the bevel. With the bevel, the dark bottom and right edge of every face sank into a groove
 * and the light top and left rose into a ridge, so neighbouring blocks looked split by gaps and the sun drew false shadows along them.
 * Drawn at the pattern size (the relief needs no more detail): 16 KB per surface.
 */
const bumps = new Map<string, THREE.CanvasTexture>();
export function bumpTexture(face: Face): THREE.CanvasTexture {
  const key = faceKey(face);
  let t = bumps.get(key);
  if (!t) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = face.p === "rockfield" ? SIZE * 2 : SIZE;
    // read back once into the texture arrays (copyLayer, writeBump): a canvas kept in memory, not on the GPU, so no readback stall
    const g = canvas.getContext("2d", { willReadFrequently: true })!;
    g.scale(canvas.width / SIZE, canvas.height / SIZE);
    withoutBevel(() => paintSurface(g, face, rngOf(key)));
    t = new THREE.CanvasTexture(canvas);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = face.p === "grassSide" ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    bumps.set(key, t);
  }
  return t;
}

export function faceTexture(face: Face): THREE.CanvasTexture {
  const key = faceKey(face);
  let t = textures.get(key);
  if (!t) {
    // drawn at twice the pattern size (D130): crisper lines when zoomed in, 64 KB per surface
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = SIZE * (face.p === "rockfield" ? 4 : 2);
    // read back into the texture arrays and the far view's colours: kept in memory (a GPU canvas stalls on every read, ~1 s per first load)
    const g = canvas.getContext("2d", { willReadFrequently: true })!;
    g.scale(canvas.width / SIZE, canvas.height / SIZE);
    paintSurface(g, face, rngOf(key));
    t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = face.p === "grassSide" ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    t.anisotropy = 4;
    textures.set(key, t);
  }
  return t;
}

/** the water surface */
export function waterTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const g = canvas.getContext("2d")!;
  g.scale(2, 2);
  paintWater(g, rngOf("water"));
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function disposePictures(): void {
  for (const kept of [textures, bumps]) {
    for (const t of kept.values()) t.dispose();
    kept.clear();
  }
}
