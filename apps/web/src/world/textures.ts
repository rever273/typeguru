/**
 * Procedural surfaces of TypeWorld: every material is drawn once on a 64×64 grid from its pattern and two colours, with a seed taken
 * from the colours, so the same block looks the same everywhere and nothing is downloaded. Textures and materials are cached and shared
 * by every block of the same surface; `disposeTextures` frees them when the page closes. This is the entry; the parts are in surfaces/:
 * paint.ts (patterns and painters), pictures.ts (textures), materials.ts (one material per surface), layers.ts (array textures).
 */
import { disposeLayers, refreshLayers } from "./surfaces/layers";
import { disposeMaterials, refreshMaterials, surfaceDetail } from "./surfaces/materials";
import { disposePictures } from "./surfaces/pictures";

export { cubeMaterial, layeredSurface, mergedMaterial, mergedSurface, setLayerLimit, shapeMaterial, surfaceLayer } from "./surfaces/layers";
export { faceMaterial, worldFade } from "./surfaces/materials";
export { faceTexture, waterTexture } from "./surfaces/pictures";

/** "beautiful" graphics on or off */
export function setSurfaceDetail(on: boolean): void {
  surfaceDetail.on = on;
  refreshMaterials();
  refreshLayers();
}

export function disposeTextures(): void {
  disposeMaterials();
  disposePictures();
  disposeLayers();
}
