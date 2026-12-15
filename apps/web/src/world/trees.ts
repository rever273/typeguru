import * as THREE from "three";
import { TREE_CLEAR_HEIGHT } from "@typeguru/core";

import { blockType, type BlockType } from "@typeguru/core";
import { shapeGeometry } from "./shapes";

export type TreeSpecies = "oak" | "cherry" | "maple" | "pine";
const treeIds = { oak: "oak_tree", cherry: "cherry_tree", maple: "oak_tree", pine: "pine_tree" };
const growth = [0.42, 0.56, 0.7, 0.84, 0.96];
const previewMaterials = new Map<string, THREE.Material[]>();

const geometries = new Map<string, THREE.BufferGeometry>();
const materials = new Map<number, THREE.MeshLambertMaterial>();
const geo = (key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry => {
  let g = geometries.get(key);
  if (!g) geometries.set(key, (g = make()));
  return g;
};
const mat = (color: number, ghost: boolean): THREE.MeshLambertMaterial => {
  const key = color * 2 + (ghost ? 1 : 0);
  let m = materials.get(key);
  if (!m) {
    m = new THREE.MeshLambertMaterial({ color, transparent: ghost, opacity: ghost ? 0.7 : 1 });
    materials.set(key, m);
  }
  return m;
};

/** Use the same branching, bark and foliage as the palette. Maple has autumn leaves. */
export function buildTree(species: TreeSpecies, stage: number, x: number, z: number, ghost: boolean,
  materialsOf: (type: BlockType) => THREE.Material[]): THREE.Group {
  const base = blockType(treeIds[species])!;
  const type = species === "maple" ? { ...base, faces: base.faces.map(f => f.p === "leaves"
    ? { ...f, c: "#d85c2b", a: "#f5a142" } : f) } : base;
  const geometry = shapeGeometry(base);
  const materials = materialsOf(type);
  if (ghost && !previewMaterials.has(species)) {
    previewMaterials.set(species, materials.map(material => {
      const copy = material.clone();
      copy.transparent = true;
      copy.opacity = 0.78;
      return copy;
    }));
  }
  const mesh = new THREE.Mesh(geometry, ghost ? previewMaterials.get(species)! : materials);
  const size = growth[stage] ?? growth[0]!;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const bounds = geometry.boundingBox!;
  const extent = Math.max(Math.abs(bounds.min.x), Math.abs(bounds.max.x), Math.abs(bounds.min.z), Math.abs(bounds.max.z));
  const width = Math.min(size, 0.49 / extent);
  mesh.scale.set(width, Math.min(size * (1 + stage * 0.12), TREE_CLEAR_HEIGHT / bounds.max.y), width);
  const group = new THREE.Group();
  group.add(mesh);
  group.position.set(x, 1, z);
  group.userData.top = 1 + mesh.scale.y * bounds.max.y;
  return group;
}

export function disposeTreeShapes(): void {
  for (const list of previewMaterials.values()) for (const m of list) m.dispose();
  previewMaterials.clear();
  for (const g of geometries.values()) g.dispose();
  for (const m of materials.values()) m.dispose();
  geometries.clear();
  materials.clear();
}

/** TG_013 stage 7: the name plaque, a small board against its wall with the ornament the owner earned (a keyboard row, a speed arrow, an accuracy ring) */
export type PlaqueStyleId = "starter" | "keyboard" | "speed" | "accuracy";
const BOARD: Record<PlaqueStyleId, number> = { starter: 0x8a6238, keyboard: 0x3a4a63, speed: 0x7a2f2f, accuracy: 0x2f6a4a };
export function buildPlaque(style: PlaqueStyleId, x: number, y: number, z: number, rot: number): THREE.Group {
  const g = new THREE.Group();
  // built facing +z with its wall at -z; turned like every block (a quarter turn per rot, seen from above)
  const board = new THREE.Mesh(geo("plaque", () => new THREE.BoxGeometry(0.72, 0.42, 0.06)), mat(BOARD[style], false));
  board.position.set(0, 0.5, -0.45 + 0.03);
  g.add(board);
  const trim = mat(0xe8d9a8, false);
  const bit = (key: string, make: () => THREE.BufferGeometry, px: number, py: number, sx = 1, sy = 1) => {
    const m = new THREE.Mesh(geo(key, make), trim);
    m.position.set(px, py, -0.45 + 0.075);
    m.scale.set(sx, sy, 1);
    g.add(m);
  };
  if (style === "keyboard") for (let i = -1; i <= 1; i++) bit("pl-key", () => new THREE.BoxGeometry(0.14, 0.14, 0.02), i * 0.2, 0.5);
  else if (style === "speed") bit("pl-arrow", () => new THREE.ConeGeometry(0.13, 0.26, 3).rotateX(Math.PI / 2), 0, 0.5);
  else if (style === "accuracy") bit("pl-ring", () => new THREE.TorusGeometry(0.1, 0.03, 6, 14), 0, 0.5);
  else bit("pl-bar", () => new THREE.BoxGeometry(0.4, 0.05, 0.02), 0, 0.5);
  g.rotation.y = (rot * Math.PI) / 2;
  g.position.set(x, y, z);
  return g;
}
