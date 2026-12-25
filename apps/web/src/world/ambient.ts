import * as THREE from "three";
import type { BlockType } from "@typeguru/core";
import { growBlocks } from "./growth";
import { cloudShader, motionShader } from "./sky";

export { Airship, Birds, Onlooker, type FlightPath } from "./life/skySights";

/**
 * D161: a livelier world at little cost. Birds and the sea's slow drift move only in the "beautiful" look while somebody is at the page
 * (the engine runs them at most 30 times a second and stops them when the tab is hidden, after a while without input or for reduced
 * motion). The patches of colour and the tufts on the land are fixed: computed with the meshes, nothing per frame.
 */

// ---------- the land ----------

/** Depth from the view centre to the far edge of the ground in an orthographic view.
 * Leave the build area clear, with a little more atmosphere at wide zooms. */
export function groundHaze(fog: THREE.Fog, distance: number, polar: number, halfHeight: number): void {
  const extent = halfHeight * Math.tan(polar);
  fog.near = distance + 3 + extent * 0.16;
  fog.far = distance + 22 + extent * 2.5;
}

/** a stable pseudo-random value in [0, 1) for a lattice point */
const hash = (x: number, z: number): number => {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** smooth value noise in [0, 1): patches about `size` cells across */
const patches = (x: number, z: number, size: number): number => {
  const fx = x / size;
  const fz = z / size;
  const x0 = Math.floor(fx);
  const z0 = Math.floor(fz);
  const tx = fx - x0;
  const tz = fz - z0;
  const sx = tx * tx * (3 - 2 * tx);
  const sz = tz * tz * (3 - 2 * tz);
  const a = hash(x0, z0) + (hash(x0 + 1, z0) - hash(x0, z0)) * sx;
  const b = hash(x0, z0 + 1) + (hash(x0 + 1, z0 + 1) - hash(x0, z0 + 1)) * sx;
  return a + (b - a) * sz;
};
/** the brightness of a cell of land: soft patches a few percent lighter or darker, so a meadow is not one flat colour */
export const landShade = (x: number, z: number): number => 0.94 + 0.1 * (0.65 * patches(x, z, 7) + 0.35 * hash(x + 911, z - 377));
/** the same patches from far away: no speckle of single cells and in steps of 2%, so that land of one kind joins into large pieces (overview.ts) */
export const farLandShade = (x: number, z: number): number => Math.round((0.94 + 0.1 * (0.65 * patches(x, z, 7) + 0.175)) * 50) / 50;

// The bit order is shared by neighbourhood updates and the corner light table.
export const RING = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

// Corner bits shared with each neighbour in RING order. Slot 8 is directly overhead.
const sharedCorners = [10, 5, 12, 3, 8, 2, 4, 1, 15] as const;
export function warmCorners(type: string, index: number): number {
  return type === "torch" || type === "street_lamp" || type === "lava" ? sharedCorners[index]! : 0;
}

/** Sky visibility at the four upper corners in world order (-x,-z), (+x,-z), (-x,+z), (+x,+z).
 * Two adjacent walls already occlude the corner regardless of the diagonal cell. */
export const cornerLight = Array.from({ length: 256 }, (_, mask) => {
  const at = (x: number, z: number, diagonal: number) => {
    const walls = Number(!!(mask & x)) + Number(!!(mask & z));
    return walls === 2 ? 0.54 : 1 - walls * 0.27 - (mask & diagonal ? 0.13 : 0);
  };
  return [at(2, 8, 128), at(1, 8, 32), at(2, 4, 64), at(1, 4, 16)] as const;
});

/** land whose top is grass carries tufts */
export const hasTufts = (t: BlockType): boolean => t.cat === "terrain" && t.faces[0]?.p === "grass";

/** Reuse the mesh and its instance matrix. The same planting always grows back on reload. */
export const variesBySite = (shape: BlockType["shape"]): boolean =>
  shape === "treeOak" || shape === "treeBirch" || shape === "treePine" || shape === "treePalm" || shape === "bush" || shape === "flowers";

/**
 * the turn (and in `scale` the size) of a plant at a cell. A flower bed (2026-12-14) keeps its square bed on the grid: it turns by
 * quarter turns only and is only taller or shorter, never narrower
 */
export function plantPose(x: number, z: number, scale: THREE.Vector3, shape?: BlockType["shape"]): number {
  if (shape === "flowers") {
    scale.set(1, 0.82 + 0.4 * hash(x - 79, z + 11), 1);
    return Math.floor(hash(x + 29, z + 37) * 4) * (Math.PI / 2);
  }
  const width = 0.83 + 0.17 * hash(x + 41, z - 67);
  scale.set(width, 0.8 + 0.37 * hash(x - 79, z + 11), width);
  return hash(x + 29, z + 37) * 2 * Math.PI;
}
/** about half the open cells of grass get a tuft, set by the cell (the same on every page) */
export const tuftAt = (x: number, z: number): { show: boolean; turn: number; dx: number; dz: number; size: number } => {
  const h = hash(x * 3 + 17, z * 5 - 11);
  return { show: h < 0.5, turn: hash(x - 5, z + 9) * Math.PI * 2, dx: (hash(x + 3, z) - 0.5) * 0.5, dz: (hash(x, z + 3) - 0.5) * 0.5, size: 0.55 + 0.85 * hash(x + 7, z + 7) };
};

let tuftShape: THREE.BufferGeometry | null = null;
/** a few blades of grass: thin triangles, both ways round, lit like the ground (normals up), dark at the root and light at the tip */
export function tuftGeometry(): THREE.BufferGeometry {
  if (tuftShape) return tuftShape;
  const pos: number[] = [];
  const col: number[] = [];
  const blades = [[0, 0, 0.22, 0.2], [0.07, 0.04, 0.17, 1.4], [-0.06, 0.05, 0.18, 2.6], [0.02, -0.07, 0.15, 3.7], [-0.05, -0.04, 0.14, 5.1], [0.09, -0.03, 0.13, 0.9]] as const;
  for (const [x, z, h, a] of blades) {
    const cx = Math.cos(a) * 0.032;
    const cz = Math.sin(a) * 0.032;
    const lean = 0.048 + Math.abs(x) * 0.55;
    const tip = [x + Math.cos(a + 1.2) * lean, h, z + Math.sin(a + 1.2) * lean];
    const a0 = [[x - cx, 0, z - cz], 0.7] as const;
    const a1 = [[x + cx, 0, z + cz], 0.7] as const;
    const top = [tip, 1.05 + h] as const;
    // both windings, so each side faces the camera with its normal up (a two-sided material would turn the back side's normal down)
    for (const [p, c] of [a0, a1, top, a1, a0, top]) {
      pos.push(p[0], p[1], p[2]);
      col.push(c, c, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.computeBoundingSphere();
  tuftShape = g;
  return g;
}

const tuftMaterials = new Map<string, THREE.Material>();
const tuftShader = (shader: THREE.WebGLProgramParametersWithUniforms): void => {
  motionShader(shader, "tuft");
  growBlocks(shader);
  cloudShader(shader);
};
/** one material per kind of grass: the colour of its top turned a little towards a sunny yellow-green, so the blades stand out from the texture */
export function tuftMaterial(t: BlockType): THREE.Material {
  let m = tuftMaterials.get(t.id);
  if (!m) {
    const c = new THREE.Color(t.faces[0]!.c).lerp(new THREE.Color(0xd8f070), 0.19);
    m = new THREE.MeshLambertMaterial({ color: c, vertexColors: true });
    // the blades bend in the wind and lie under the drifting cloud shadows (sky.ts)
    m.onBeforeCompile = tuftShader;
    tuftMaterials.set(t.id, m);
  }
  return m;
}

export function disposeAmbient(): void {
  tuftShape?.dispose();
  tuftShape = null;
  for (const m of tuftMaterials.values()) m.dispose();
  tuftMaterials.clear();
}
