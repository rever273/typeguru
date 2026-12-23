import * as THREE from "three";
import type { BlockShape, BlockType } from "@typeguru/core";
import { Builder, at, cubeSlots, one, rodIn, cloth, steps } from "./shapeSets/builder";
import { furnitureShape } from "./shapeSets/furniture";
import { gardenShape } from "./shapeSets/garden";
import { wallPieceShape } from "./shapeSets/wallPieces";
import { wallDecorShape } from "./shapeSets/wallDecor";
import { ancientShape } from "./shapeSets/ancient";
import { streetShape } from "./shapeSets/street";
import { uniqueShape } from "./shapeSets/unique";
import { achievementShape } from "./shapeSets/achievements";
import { rareShape } from "./shapeSets/rare";
import { CANOPY, FLOWERS, farShape } from "./shapeSets/far";
import { buildFlat } from "./flatForms";

/**
 * The shapes of TypeWorld, built from a few primitives. A cell is 1×1×1 with its origin at the bottom centre: x and z from -0.5 to 0.5,
 * y from 0 to 1. Every triangle carries a material slot that indexes the block type's `faces` (cube-like shapes: 0 top, 1 side,
 * 2 bottom). Texture coordinates are projected from the position, so every shape has the same texel size as a cube. One geometry per
 * shape is shared by all block types of that shape. The basic shapes are drawn here; every themed piece is in its file under shapeSets/
 * (a new piece goes into the set of its theme).
 */


/** the themed shape sets, tried in turn by make() for a shape it does not draw itself */
const SHAPE_SETS = [furnitureShape, gardenShape, wallPieceShape, wallDecorShape, ancientShape, streetShape, uniqueShape, achievementShape, rareShape] as const;

function make(shape: BlockShape | "canopy" | "portal" | "chestBase" | "chestLid" | "footbridgeWood" | "footbridgeStone",glyph: NonNullable<BlockType["glyph"]> = [], remap: readonly number[] = [], letterPedestal = true, keep?: { builder?: Builder }): THREE.BufferGeometry {
  const b = new Builder();
  if (keep) keep.builder = b;
  switch (shape) {
    case "cube":
      b.box(-0.5, 0, -0.5, 0.5, 1, 0.5, cubeSlots);
      break;
    case "canopy":
      cloth(b, 0, 1, CANOPY, 0.1);
      for (const x of [-0.465, 0.465]) for (const z of [-0.46, 0.46])
        b.box(x - 0.02, 0, z - 0.02, x + 0.02, 0.26, z + 0.02, () => 2);
      break;
    case "slab":
      b.box(-0.5, 0, -0.5, 0.5, 0.5, 0.5, cubeSlots);
      break;
    case "floor":
      b.box(-0.5, 0, -0.5, 0.5, 0.125, 0.5, cubeSlots);
      break;
    case "stairs":
      steps(b);
      break;
    case "roof": {
      // a wedge rising from the front edge (z = 0.5) to the back (z = -0.5)
      const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
      const [fl, fr, bl, br, tl, tr] = [v(-0.5, 0, 0.5), v(0.5, 0, 0.5), v(-0.5, 0, -0.5), v(0.5, 0, -0.5), v(-0.5, 1, -0.5), v(0.5, 1, -0.5)];
      b.tri(0, fl, fr, tr);
      b.tri(0, fl, tr, tl);
      b.tri(1, fl, bl, br);
      b.tri(1, fl, br, fr);
      b.tri(1, br, bl, tl);
      b.tri(1, br, tl, tr);
      b.tri(1, fl, tl, bl);
      b.tri(1, fr, br, tr);
      break;
    }
    case "portal":
      b.box(-0.43, 0.07, -0.036, 0.43, 0.93, 0.036, one);
      for (const x of [-0.5, 0.42]) b.box(x, 0.08, -0.09, x + 0.08, 0.92, 0.09, () => 1);
      for (const y of [0, 0.92]) b.box(-0.5, y, -0.105, 0.5, y + 0.08, 0.105, () => 1);
      break;
    case "panel":
      b.box(-0.5, 0, -0.06, 0.5, 1, 0.06, (dir, axis) => (dir === "side" && axis === "z" ? 0 : 1));
      for (const y of [0, 0.955]) b.box(-0.5, y, -0.068, 0.5, y + 0.045, 0.068, () => 1);
      break;
    case "door":
      b.box(-0.45, 0, -0.08, 0.45, 1, 0.08, (dir, axis) => (dir === "side" && axis === "z" ? 0 : 1));
      b.box(-0.5, 0, -0.1, -0.45, 1, 0.1, () => 1);
      b.box(0.45, 0, -0.1, 0.5, 1, 0.1, () => 1);
      b.box(-0.5, 0.92, -0.115, 0.5, 1, 0.115, () => 1);
      // D199: a mat (2) over the ground of the doorway
      b.box(-0.49, 0, -0.49, 0.49, 0.03, 0.49, () => 2);
      break;
    case "column":
      b.box(-0.44, 0, -0.44, 0.44, 0.11, 0.44, one, 0.035);
      b.profile(0, 10, [[0.38, 0.11], [0.29, 0.19], [0.235, 0.82], [0.38, 0.9]]);
      b.box(-0.4, 0.9, -0.4, 0.4, 1, 0.4, one, -0.04);
      break;
    case "chimney":
    case "chimneySlope" as BlockShape: {
      // on a sloping roof piece (fittedPieces.ts) the shaft goes on into the roof below, as deep as the slope is low under its front edge
      if (shape !== "chimney") b.box(-0.28, -0.8, -0.28, 0.28, 0, 0.28, one);
      b.box(-0.28, 0, -0.28, 0.28, 0.86, 0.28, one);
      b.box(-0.36, 0.86, -0.36, 0.36, 1, 0.36, () => 1);
      // 2026-12-19: four puffs of smoke (2), built a hundredth of their size inside the cap; the smoke motion (sky.ts) lets them out,
      // their number in uv.x - 10 (unseen without motion, and their shadow stays inside the cap)
      for (let k = 0; k < 4; k++) {
        const puff = new THREE.IcosahedronGeometry(1, 1);
        const pos = puff.getAttribute("position");
        for (let i = 0; i < pos.count; i += 3) {
          const v = (j: number) => new THREE.Vector3().fromBufferAttribute(pos, j).multiplyScalar(0.01).add(new THREE.Vector3(0, 0.93, 0));
          b.tri(2, v(i), v(i + 1), v(i + 2), () => [10 + k, 0]);
        }
        puff.dispose();
      }
      break;
    }
    case "arch": {
      const opening = new THREE.Shape();
      opening.moveTo(-0.5, 0);
      opening.lineTo(-0.31, 0);
      for (let k = 0; k <= 8; k++) {
        const angle = Math.PI * k / 8;
        opening.lineTo(-0.31 * Math.cos(angle), 0.53 + 0.31 * Math.sin(angle));
      }
      opening.lineTo(0.31, 0);
      opening.lineTo(0.5, 0);
      opening.lineTo(0.5, 1);
      opening.lineTo(-0.5, 1);
      opening.closePath();
      b.mesh(new THREE.ExtrudeGeometry(opening, { depth: 1, bevelEnabled: false }), 0, at(0, 0, -0.5));
      break;
    }
    case "fence":
      b.box(-0.47, 0, -0.06, -0.33, 0.9, 0.06, one);
      b.box(0.33, 0, -0.06, 0.47, 0.9, 0.06, one);
      b.box(-0.5, 0.28, -0.04, 0.5, 0.38, 0.04, one);
      b.box(-0.5, 0.62, -0.04, 0.5, 0.72, 0.04, one);
      for (const x of [-0.4, 0.4]) b.box(x - 0.09, 0.9, -0.09, x + 0.09, 0.99, 0.09, one, 0.065);
      break;
    case "bridge":
      // D151: a deck at the height of a road (the land's top is 1, a road adds 0.125) over the water (0.85), running along z:
      // the deck (0, its top), beams, posts down into the water and a rail on both sides (1)
      b.box(-0.5, 0.97, -0.5, 0.5, 1.125, 0.5, (dir) => (dir === "top" ? 0 : 1));
      b.box(-0.42, 0.82, -0.5, -0.3, 0.97, 0.5, () => 1);
      b.box(0.3, 0.82, -0.5, 0.42, 0.97, 0.5, () => 1);
      b.box(-0.42, 0, -0.07, -0.28, 0.82, 0.07, () => 1);
      b.box(0.28, 0, -0.07, 0.42, 0.82, 0.07, () => 1);
      for (const x of [-0.5, 0.42]) {
        b.box(x, 1.125, -0.06, x + 0.08, 1.46, 0.06, () => 1, 0.012);
        b.box(x, 1.335, -0.5, x + 0.08, 1.42, 0.5, () => 1);
      }
      break;
    case "footbridgeWood":
    case "footbridgeStone": {
      // 2026-12-21: a footbridge at the height of the bridge deck, running along z: a narrow deck (0, its top) on two beams (1) over thin posts
      // into the water, and a low rail on both sides: a post at each end and a handrail (wood), or a solid parapet with a cap (stone)
      b.box(-0.34, 0.97, -0.5, 0.34, 1.125, 0.5, (dir) => (dir === "top" ? 0 : 1));
      b.box(-0.3, 0.86, -0.5, -0.22, 0.97, 0.5, () => 1);
      b.box(0.22, 0.86, -0.5, 0.3, 0.97, 0.5, () => 1);
      for (const x of [-0.26, 0.26]) b.box(x - 0.045, 0, -0.045, x + 0.045, 0.86, 0.045, () => 1);
      for (const x of [-0.34, 0.27]) {
        if (shape === "footbridgeStone") {
          b.box(x, 1.125, -0.5, x + 0.07, 1.3, 0.5, () => 1);
          b.box(x - 0.02, 1.3, -0.5, x + 0.09, 1.355, 0.5, () => 1);
        } else {
          for (const z of [-0.44, 0.44]) b.box(x, 1.125, z - 0.04, x + 0.07, 1.4, z + 0.04, () => 1, 0.01);
          b.box(x, 1.32, -0.5, x + 0.07, 1.39, 0.5, () => 1);
          b.box(x + 0.015, 1.2, -0.5, x + 0.055, 1.24, 0.5, () => 1);
        }
      }
      break;
    }
    case "treeOak":
    case "treeBirch": {
      const birch = shape === "treeBirch";
      const spread = birch ? 0.14 : 0.23;
      const height = birch ? 0.76 : 0.61;
      b.mesh(new THREE.CylinderGeometry(0.045, birch ? 0.065 : 0.105, height, 6), 0, at(0, height / 2, 0));
      for (const side of [-1, 1]) {
        const x = side * spread;
        const y = height + side * 0.065;
        rodIn(b, 0, new THREE.Vector3(0, height - 0.29, 0), new THREE.Vector3(x, y, -x / 3), 0.033);
        b.mesh(new THREE.IcosahedronGeometry(birch ? 0.18 : 0.26, 0), 1, at(x, y, -x / 3, 1, birch ? 1.36 : 0.94, 1.15, side));
      }
      b.mesh(new THREE.IcosahedronGeometry(birch ? 0.24 : 0.34, 1), 1, at(-0.04, height + 0.18, 0.04, 1, birch ? 1.35 : 1, 1.1));
      break;
    }
    case "treePine":
      b.mesh(new THREE.CylinderGeometry(0.055, 0.085, 0.4, 6), 0, at(0, 0.2, 0));
      for (let i = 0; i < 4; i++) {
        const radius = 0.45 - i * 0.085;
        b.mesh(new THREE.ConeGeometry(radius, 0.44 - i * 0.025, 7), 1, at(0, 0.46 + i * 0.18, 0, 1, 1, 1, i * 0.45));
      }
      break;
    case "treePalm":
      b.mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.86, 6), 0, at(0.04, 0.43, 0, 1, 1, 1, 0, -0.09));
      for (let k = 0; k < 8; k++) {
        const angle = k * Math.PI / 4;
        const point = (r: number, y: number, w = 0) =>
          new THREE.Vector3(0.08 + Math.cos(angle) * r - Math.sin(angle) * w, y, Math.sin(angle) * r + Math.cos(angle) * w);
        const base = point(0, 0.85);
        const ridge = point(0.21, 1 + (k % 2) * 0.06);
        const tip = point(0.43, 0.68 + (k % 2) * 0.15);
        for (const side of [-1, 1]) {
          const edge = point(0.22, ridge.y - 0.085, side * 0.1);
          // Thin folded fronds are visible from above and below.
          b.tri(1, base, ridge, edge);
          b.tri(1, edge, ridge, base);
          b.tri(1, ridge, tip, edge);
          b.tri(1, edge, tip, ridge);
        }
      }
      break;
    case "bush":
      for (const x of [-0.23, 0, 0.23]) {
        b.mesh(new THREE.IcosahedronGeometry(x ? 0.25 : 0.33, 0), 0, at(x, x ? 0.2 : 0.28, x ? 0.06 : -0.06, 1, 1, 1.3, x * 4));
      }
      break;
    case "flowers": {
      // 2026-12-14 (owner: "vary the flowers' form"): a bed (0) of seven flowers of three kinds on leaning stems of uneven height:
      // tulip cups, open daisies and round blooms (1); the engine also turns each bed a quarter turn and stretches it by its place
      b.box(-0.45, 0, -0.45, 0.45, 0.04, 0.45, one);
      FLOWERS.forEach(({ x, z, h, top, kind }, i) => {
        rodIn(b, 0, new THREE.Vector3(x, 0.03, z), top, 0.016);
        if (i % 2 === 0) b.mesh(new THREE.BoxGeometry(0.12, 0.022, 0.05), 0, at(x, h * 0.45, z, 1, 1, 1, i, 0.38));
        if (kind === 0) {
          // a tulip: a cup opening upwards
          b.mesh(new THREE.CylinderGeometry(0.078, 0.03, 0.09, 6), 1, at(top.x, h + 0.035, top.z, 1, 1, 1, i, 0.2 * Math.cos(i)));
        } else if (kind === 1) {
          // a daisy: five petals round a small heart, tipped a little towards the sky
          for (let k = 0; k < 5; k++) {
            const a = i + (k * 2 * Math.PI) / 5;
            b.mesh(new THREE.BoxGeometry(0.075, 0.014, 0.034), 1, at(top.x + Math.cos(a) * 0.045, h + 0.012, top.z - Math.sin(a) * 0.045, 1, 1, 1, a, 0.3));
          }
          b.mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.03, 6), 1, at(top.x, h + 0.02, top.z, 1, 1, 1));
        } else {
          // a round bloom, like a clover or an allium head
          b.mesh(new THREE.IcosahedronGeometry(0.055, 0), 1, at(top.x, h + 0.035, top.z, 1, 0.9, 1, i));
        }
      });
      break;
    }
    case "boulder":
      b.mesh(new THREE.DodecahedronGeometry(0.42, 0), 0, at(-0.075, 0.27, -0.06, 1.02, 0.75, 0.94, 0.4, -0.16));
      b.mesh(new THREE.IcosahedronGeometry(0.21, 0), 0, at(0.29, 0.125, 0.23, 1, 0.81, 1.15, 0.7));
      break;
    case "lamp":
      b.mesh(new THREE.CylinderGeometry(0.095, 0.15, 0.14, 8), 0, at(0, 0.07, 0));
      b.mesh(new THREE.CylinderGeometry(0.034, 0.05, 0.59, 8), 0, at(0, 0.435, 0));
      b.mesh(new THREE.CylinderGeometry(0.15, 0.055, 0.075, 4), 0, at(0, 0.755, 0, 1, 1, 1, Math.PI / 4));
      b.box(-0.1, 0.792, -0.1, 0.1, 1.02, 0.1, () => 1);
      for (const x of [-0.1, 0.1]) for (const z of [-0.1, 0.1])
        b.box(x - 0.013, 0.79, z - 0.013, x + 0.013, 1.02, z + 0.013, one);
      b.mesh(new THREE.CylinderGeometry(0.035, 0.225, 0.12, 4), 0, at(0, 1.08, 0, 1, 1, 1, Math.PI / 4));
      break;
    case "bench":
      for (const z of [-0.13, 0, 0.13]) b.box(-0.46, 0.33, z - 0.058, 0.46, 0.39, z + 0.058, one);
      for (const y of [0.51, 0.67]) b.box(-0.46, y - 0.066, -0.2, 0.46, y + 0.066, -0.145, one);
      for (const x of [-0.35, 0.35]) {
        b.box(x - 0.03, 0, -0.245, x + 0.03, 0.71, -0.195, () => 1);
        b.box(x - 0.03, 0, 0.1, x + 0.03, 0.33, 0.16, () => 1);
        b.box(x - 0.033, 0.27, -0.22, x + 0.033, 0.33, 0.17, () => 1);
      }
      break;
    case "keyboard": {
      // a pedestal (0), a tilted marble keyboard (1) with rows of keys (2): the TypeGuru monument
      // taller than one cell on purpose: the monument rises above its neighbours
      b.box(-0.5, 0, -0.5, 0.5, 0.26, 0.5, () => 0);
      b.box(-0.44, 0.26, -0.44, 0.44, 0.36, 0.44, one, 0.065);
      const tilt = new THREE.Matrix4().makeRotationX(0.95).setPosition(0, 0.86, 0.05);
      const keyboard = new THREE.BoxGeometry(0.96, 0.12, 0.78);
      b.mesh(keyboard, 1, tilt);
      const rows = [10, 10, 9, 8];
      rows.forEach((count, r) => {
        const w = 0.075;
        const start = -((count - 1) * (w + 0.012)) / 2;
        for (let k = 0; k < count; k++) {
          const key = new THREE.BoxGeometry(w, 0.05, w);
          b.mesh(key, 2, new THREE.Matrix4().multiplyMatrices(tilt, new THREE.Matrix4().makeTranslation(start + k * (w + 0.012) + (r % 2) * 0.02, 0.08, -0.27 + r * 0.13)));
        }
      });
      const space = new THREE.BoxGeometry(0.42, 0.05, 0.07);
      b.mesh(space, 2, new THREE.Matrix4().multiplyMatrices(tilt, new THREE.Matrix4().makeTranslation(0, 0.08, 0.27)));
      // the back stand that holds it up
      b.box(-0.3, 0.36, -0.36, 0.3, 0.95, -0.2, () => 0);
      break;
    }
    case "letter": {
      if (letterPedestal) {
        b.box(-0.46, 0, -0.23, 0.46, 0.09, 0.23, one);
        b.box(-0.43, 0.09, -0.17, 0.43, 0.14, 0.17, one);
      }
      const contours = glyph.map((row) => {
        const points: THREE.Vector2[] = [];
        for (let i = 0; i < row.length; i += 2)
          points.push(new THREE.Vector2((row[i]! - 5) * 0.071, 0.158 + row[i + 1]! * 0.086));
        return points;
      });
      const outline = new THREE.Shape(contours[0]);
      outline.holes = contours.slice(1).map((points) => new THREE.Path(points));
      // Pale front and back, with a contrasting stone bevel around every opening.
      const depth = 0.065;
      const letter = new THREE.ExtrudeGeometry(outline, {
        depth, bevelSegments: 1, bevelSize: 0.021, bevelThickness: 0.014,
      }).translate(0, 0, -depth / 2);
      const pos = letter.getAttribute("position");
      for (const { start, count, materialIndex } of letter.groups) {
        const point = (i: number) => new THREE.Vector3().fromBufferAttribute(pos, i);
        for (let i = start; i < start + count; i += 3)
          b.tri(materialIndex === 0 ? 1 : 0, point(i), point(i + 1), point(i + 2));
      }
      letter.dispose();
      break;
    }
    default:
      // every other shape is in one of the themed sets (shapeSets/)
      SHAPE_SETS.some((set) => set(b, shape));
  }
  return b.build(remap);
}

const cache = new Map<string, THREE.BufferGeometry>();
/** one geometry per shape (a letter monument per letter) */
/**
 * a cube in one material group (the region cube meshes of engine.ts pick top and side pictures in their shader), without its underside: the
 * camera and the sun are always above
 */
export function plainCubeGeometry(): THREE.BufferGeometry {
  // a name of its own: the whole cube with one surface is kept as "cube|0,0,0" (shapeGeometry)
  const key = "regionCube";
  let g = cache.get(key);
  if (!g) {
    g = withoutUndersides(make("cube", [], [0, 0, 0]));
    cache.set(key, g);
  }
  return g;
}

/** whether a face looks (almost) straight down: the camera looks down by 20 degrees or more and the sun stands higher, so neither meets it */
export const underside = (ny: number): boolean => ny < -0.97;
function withoutUndersides(source: THREE.BufferGeometry): THREE.BufferGeometry {
  const normal = source.getAttribute("normal");
  const kept: number[] = [];
  for (let v = 0; v < normal.count; v++) if (!underside(normal.getY(v))) kept.push(v);
  const g = new THREE.BufferGeometry();
  for (const [name, from] of Object.entries(source.attributes))
    g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(kept.flatMap((v) => Array.from({ length: from.itemSize }, (_, k) => from.getComponent(v, k)))), from.itemSize));
  g.addGroup(0, kept.length, 0);
  g.boundingBox = source.boundingBox;
  g.boundingSphere = source.boundingSphere;
  source.dispose();
  return g;
}

export function shapeGeometry(t: BlockType): THREE.BufferGeometry {
  const remap = slotsOf(t);
  const shape = t.id === "canvas" ? "canopy" : t.id === "magic_portal" ? "portal" : t.id === "footbridge_wood" ? "footbridgeWood" : t.id === "footbridge_stone" ? "footbridgeStone" : t.shape;
  const key = `${shape === "letter" ? `letter:${t.id}` : shape}|${remap.join(",")}`;
  let g = cache.get(key);
  if (!g) {
    g = make(shape, t.glyph, remap);
    cache.set(key, g);
  }
  return g;
}

/** 2026-12-23: the light form a heavy piece is drawn with when its cell is only a few pixels wide (shapeSets/far.ts), or null */
export function farGeometry(t: BlockType): THREE.BufferGeometry | null {
  if (t.id !== "canvas" && t.shape !== "flowers" && t.shape !== "column") return null;
  const remap = slotsOf(t);
  const key = `far:${t.id === "canvas" ? "canopy" : t.shape}|${remap.join(",")}`;
  let g = cache.get(key);
  if (!g) {
    const b = new Builder();
    farShape(b, t);
    g = b.build(remap);
    cache.set(key, g);
  }
  return g;
}

/** The wizard uses the same extruded glyph as the monument, without its pedestal. */
export function freestandingLetterGeometry(t: BlockType): THREE.BufferGeometry {
  const key = `freestanding-letter:${t.id}`;
  let geometry = cache.get(key);
  if (!geometry) {
    geometry = make("letter", t.glyph, slotsOf(t), false);
    cache.set(key, geometry);
  }
  return geometry;
}

/** D162: a roof piece or stairs turned into an outer (hip) or inner (valley) corner; `s` is where the second slope rises (local ±x) */
function makeCorner(shape: BlockShape, kind: "outer" | "inner", s: 1 | -1, remap: readonly number[]): THREE.BufferGeometry {
  const b = new Builder();
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  /** a flat polygon, wound so its normal points along `out` */
  const face = (slot: number, pts: THREE.Vector3[], out: THREE.Vector3, uv?: (v: THREE.Vector3) => readonly [number, number]) => {
    for (let i = 1; i + 1 < pts.length; i++) {
      const [a, c, d] = [pts[0]!, pts[i]!, pts[i + 1]!];
      const n = new THREE.Vector3().subVectors(c, a).cross(new THREE.Vector3().subVectors(d, a));
      if (n.dot(out) >= 0) b.tri(slot, a, c, d, uv);
      else b.tri(slot, a, d, c, uv);
    }
  };
  // D163: the slope rising towards s·x carries the roof's surface turned a quarter, so its rows of tiles run along its eave like those of
  // the slope rising towards -z (whose texture runs from the ridge, v = 0, down to the eave, v = 1) and meet them on the hip or valley
  const across = (p: THREE.Vector3) => [s * p.z + 0.5, 0.5 - s * p.x] as const;
  if (shape === "stairs") {
    steps(b, kind, s);
    return b.build(remap);
  }
  // a roof: the slope (0) rises towards -z and towards s·x; the lower of the two (outer) or the higher (inner); the rest (1)
  const h = s * 0.5;
  const [q0, a0, c0, d0] = [v(h, 0, -0.5), v(-h, 0, -0.5), v(h, 0, 0.5), v(-h, 0, 0.5)];
  const [q1, a1, c1] = [v(h, 1, -0.5), v(-h, 1, -0.5), v(h, 1, 0.5)];
  if (kind === "outer") {
    face(0, [q1, a0, d0], v(-s, 1, 0), across);
    face(0, [q1, d0, c0], v(0, 1, 1));
    face(1, [a0, q0, q1], v(0, 0, -1));
    face(1, [q0, c0, q1], v(s, 0, 0));
  } else {
    face(0, [d0, a1, q1], v(0, 1, 1));
    face(0, [d0, q1, c1], v(-s, 1, 0), across);
    face(1, [a0, q0, q1, a1], v(0, 0, -1));
    face(1, [q0, c0, c1, q1], v(s, 0, 0));
    face(1, [a0, a1, d0], v(-s, 0, 0));
    face(1, [c0, c1, d0], v(0, 0, 1));
  }
  face(1, [a0, d0, c0, q0], v(0, -1, 0));
  return b.build(remap);
}

/** D162: the corner form of a roof piece or stairs (one geometry per shape, form and surfaces) */
export function cornerGeometry(t: BlockType, kind: "outer" | "inner", side: 1 | -1): THREE.BufferGeometry {
  const remap = slotsOf(t);
  const key = `${t.shape}:${kind}:${side}|${remap.join(",")}`;
  let g = cache.get(key);
  if (!g) {
    g = makeCorner(t.shape, kind, side, remap);
    cache.set(key, g);
  }
  return g;
}

/** 2026-12-21: the form of a road that curves or of a paving tile that joins across (flatForms.ts) */
export function flatFormGeometry(t: BlockType, form: string): THREE.BufferGeometry {
  const remap = slotsOf(t);
  const key = `${t.shape}:${form}|${t.faces[0]?.p}|${remap.join(",")}`;
  let g = cache.get(key);
  if (!g) {
    g = buildFlat(t, form, remap);
    cache.set(key, g);
  }
  return g;
}

/**
 * The two halves of a treasure chest for its opening animation: the body with a rim, and the lid, moved so that its back hinge is the
 * origin. The surfaces are the same as the whole chest's, so swapping the standing chest for these shows no seam.
 */
export function chestPartGeometry(t: BlockType, part: "base" | "lid"): THREE.BufferGeometry {
  const remap = slotsOf(t);
  const key = `chest:${part}|${remap.join(",")}`;
  let g = cache.get(key);
  if (!g) {
    g = make(part === "base" ? "chestBase" : "chestLid", t.glyph, remap);
    if (part === "lid") {
      g.translate(0, -0.34, 0.25);
      g.computeBoundingSphere();
      g.computeBoundingBox();
    }
    cache.set(key, g);
  }
  return g;
}

/** one moving piece of an animated block: its geometry is in block coordinates moved so that `pivot` is the origin */
interface AnimPart { name: string; geometry: THREE.BufferGeometry; pivot: readonly [number, number, number]; parent?: string }
type PartDef = { name: string; pivot: readonly [number, number, number]; parent?: string; build: (b: Builder) => void };
const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/**
 * The blocks that open, nod or squash when clicked (interactions.ts) are drawn in pieces while they play, with the same surfaces as the
 * whole block (the standing block is hidden meanwhile), so a piece can turn on its own hinge. The pieces together are the whole block
 * (parts that hide inside others may differ in what is not visible); parents come before their children.
 */
const ANIM: Readonly<Record<string, readonly PartDef[]>> = {
  owl: [
    { name: "body", pivot: [0, 0, 0], build: (b) => {
      b.box(-0.26, 0, -0.22, 0.26, 0.1, 0.22, one, 0.02);
      b.mesh(new THREE.IcosahedronGeometry(1, 1), 0, at(0, 0.36, 0, 0.22, 0.27, 0.19));
      for (const s of [-1, 1]) {
        b.mesh(new THREE.IcosahedronGeometry(1, 0), 0, at(s * 0.2, 0.36, -0.01, 0.06, 0.2, 0.14, 0, s * 0.15));
        b.box(s * 0.07 - 0.035, 0.1, 0.09, s * 0.07 + 0.035, 0.13, 0.17, () => 2);
      }
    } },
    { name: "head", pivot: [0, 0.7, 0.01], build: (b) => {
      b.mesh(new THREE.IcosahedronGeometry(1, 1), 0, at(0, 0.7, 0.01, 0.19, 0.15, 0.17));
      for (const s of [-1, 1]) b.mesh(new THREE.ConeGeometry(0.045, 0.12, 5), 0, at(s * 0.12, 0.85, 0, 1, 1, 1, 0, -s * 0.35));
      b.mesh(new THREE.ConeGeometry(0.025, 0.07, 4), 2, at(0, 0.66, 0.17, 1, 1, 1, 0, 0, Math.PI - 0.4));
    } },
    { name: "eyes", pivot: [0, 0.72, 0.15], parent: "head", build: (b) => {
      for (const s of [-1, 1]) {
        b.mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.02, 12), 1, at(s * 0.075, 0.72, 0.15, 1, 1, 1, 0, 0, Math.PI / 2 - 0.15));
        b.mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.012, 8), 2, at(s * 0.075, 0.72, 0.163, 1, 1, 1, 0, 0, Math.PI / 2 - 0.15));
      }
    } },
  ],
  duck: [
    { name: "body", pivot: [0, 0, 0], build: (b) => {
      b.mesh(new THREE.SphereGeometry(1, 18, 12), 0, at(0, 0.25, -0.04, 0.31, 0.24, 0.37));
      b.mesh(new THREE.ConeGeometry(0.11, 0.2, 10), 0, at(0, 0.4, -0.37, 1, 1, 1, 0, 0, -0.8));
      for (const s of [-1, 1]) b.mesh(new THREE.SphereGeometry(1, 12, 8), 0, at(s * 0.28, 0.3, -0.06, 0.06, 0.13, 0.21, 0, s * 0.2));
      b.mesh(new THREE.SphereGeometry(0.175, 16, 12), 0, at(0, 0.6, 0.14));
      for (const s of [-1, 1]) b.mesh(new THREE.SphereGeometry(0.026, 8, 6), 2, at(s * 0.085, 0.67, 0.28));
    } },
    // the upper bill is the whole bill of the standing duck; a lower jaw hides inside it until the beak opens
    { name: "bill", pivot: [0, 0.56, 0.24], parent: "body", build: (b) => b.mesh(new THREE.SphereGeometry(1, 12, 8), 1, at(0, 0.56, 0.32, 0.11, 0.045, 0.1)) },
    { name: "jaw", pivot: [0, 0.55, 0.24], parent: "body", build: (b) => b.mesh(new THREE.SphereGeometry(1, 12, 8), 1, at(0, 0.545, 0.32, 0.09, 0.02, 0.085)) },
  ],
  gift: [
    { name: "base", pivot: [0, 0, 0], build: (b) => {
      b.box(-0.3, 0, -0.3, 0.3, 0.39, 0.3, one);
      b.box(-0.317, 0, -0.06, 0.317, 0.39, 0.06, () => 1);
      b.box(-0.06, 0, -0.317, 0.06, 0.39, 0.317, () => 1);
    } },
    { name: "lid", pivot: [0, 0.39, -0.316], build: (b) => {
      b.box(-0.316, 0.39, -0.316, 0.316, 0.464, 0.316, one, 0.008);
      b.box(-0.317, 0.39, -0.06, 0.317, 0.467, 0.06, () => 1);
      b.box(-0.06, 0.39, -0.317, 0.06, 0.47, 0.317, () => 1);
      for (const s of [-1, 1]) b.mesh(new THREE.TorusGeometry(0.07, 0.02, 4, 9), 1, at(s * 0.065, 0.51, 0, 1.3, 0.68, 1, 0, s * 0.48));
    } },
  ],
  balloon: [
    { name: "basket", pivot: [0, 0, 0], build: (b) => {
      b.mesh(new THREE.CylinderGeometry(0.105, 0.085, 0.05, 10), 2, at(0, 0.25, 0));
      b.box(-0.12, 0, -0.12, 0.12, 0.14, 0.12, () => 1, -0.012);
      for (const x of [-0.1, 0.1]) for (const z of [-0.1, 0.1]) rodIn(b, 2, V3(x, 0.14, z), V3(x * 0.65, 0.24, z * 0.65), 0.008);
    } },
    { name: "envelope", pivot: [0, 0.24, 0], build: (b) =>
      b.profile(0, 16, [[0.08, 0.24], [0.16, 0.32], [0.32, 0.53], [0.365, 0.69], [0.32, 0.84], [0.205, 0.95], [0.09, 0.99], [0.001, 0.99]], true) },
  ],
  mushroom: [
    { name: "stem", pivot: [0, 0, 0], build: (b) => b.profile(0, 8, [[0.16, 0], [0.1, 0.33], [0.14, 0.54], [0.43, 0.6]]) },
    { name: "cap", pivot: [0, 0.6, 0], build: (b) => {
      b.mesh(new THREE.CylinderGeometry(0.45, 0.43, 0.04, 12), 0, at(0, 0.62, 0));
      b.mesh(new THREE.SphereGeometry(0.46, 12, 5, 0, Math.PI * 2, 0, Math.PI / 2), 1, at(0, 0.64, 0, 1, 0.72, 1));
    } },
  ],
  cactus: [
    { name: "trunk", pivot: [0, 0, 0], build: (b) => b.profile(0, 8, [[0.13, 0], [0.15, 0.71], [0.105, 0.84], [0.001, 0.89]]) },
    { name: "armR", pivot: [0.1, 0.42, 0], build: (b) => {
      b.mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.2, 8), 0, at(0.2, 0.42, 0, 1, 1, 1, 0, Math.PI / 2));
      b.mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.26, 8), 0, at(0.28, 0.58, 0));
    } },
    { name: "armL", pivot: [-0.1, 0.56, 0], build: (b) => {
      b.mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.16, 8), 0, at(-0.18, 0.56, 0, 1, 1, 1, 0, Math.PI / 2));
      b.mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.2, 8), 0, at(-0.24, 0.68, 0));
    } },
    { name: "flower", pivot: [0, 0.89, 0], build: (b) => {
      for (const x of [-0.055, 0, 0.055]) b.mesh(new THREE.OctahedronGeometry(0.063), 1, at(x, 0.89, 0, 1, 1.4, 1, 0, -x * 10));
    } },
  ],
  manhole: [
    { name: "road", pivot: [0, 0, 0], build: (b) => b.box(-0.48, 0, -0.48, 0.48, 0.03, 0.48, () => 1) },
    { name: "cover", pivot: [-0.41, 0.03, 0], build: (b) => {
      b.mesh(new THREE.CylinderGeometry(0.4, 0.42, 0.05, 28), 0, at(0, 0.045, 0));
      for (const r of [0.33, 0.2]) b.mesh(new THREE.TorusGeometry(r, 0.016, 4, 28), 0, at(0, 0.072, 0, 1, 1, 1, 0, 0, Math.PI / 2));
      for (let k = 0; k < 4; k++) b.mesh(new THREE.BoxGeometry(0.62, 0.022, 0.03), 0, at(0, 0.077, 0, 1, 1, 1, (k * Math.PI) / 4));
      b.mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.03, 12), 0, at(0, 0.085, 0));
    } },
  ],
  bell: [
    { name: "frame", pivot: [0, 0, 0], build: (b) => {
      for (const x of [-0.44, 0.36]) {
        b.box(x, 0, -0.06, x + 0.08, 0.95, 0.06, () => 1);
        b.box(x - 0.04, 0, -0.2, x + 0.12, 0.06, 0.2, () => 1);
      }
      b.box(-0.46, 0.88, -0.07, 0.46, 0.98, 0.07, () => 1);
      b.box(-0.03, 0.8, -0.03, 0.03, 0.88, 0.03, one);
    } },
    { name: "bell", pivot: [0, 0.84, 0], build: (b) =>
      b.profile(0, 14, [[0.24, 0.295], [0.29, 0.295], [0.29, 0.33], [0.204, 0.39], [0.145, 0.58], [0.13, 0.74], [0.085, 0.8], [0.001, 0.81]]) },
    { name: "clapper", pivot: [0, 0.84, 0], parent: "bell", build: (b) => {
      b.mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.22, 6), 0, at(0, 0.37, 0));
      b.mesh(new THREE.IcosahedronGeometry(0.052, 0), 0, at(0, 0.25, 0));
    } },
  ],
};

/**
 * D191 rare pieces: the pieces are named in the shape itself (Builder.part), so they always add up to the standing block. Each lists its
 * pieces with their hinges; "base" is everything not named. Parents come before their children.
 */
type PieceDef = { name: string; pivot: readonly [number, number, number]; parent?: string };
const ANIM_PIECES: Readonly<Record<string, readonly PieceDef[]>> = {
  scooter: [{ name: "base", pivot: [0, 0, 0] }, { name: "wheelBack", pivot: [0, 0.075, -0.36], parent: "base" }, { name: "wheelFront", pivot: [0, 0.075, 0.33], parent: "base" }],
  inkwell: [{ name: "base", pivot: [0, 0, 0] }, { name: "quill", pivot: [0.01, 0.38, 0] }],
  streetClock: [{ name: "base", pivot: [0, 0, 0] }, { name: "hour", pivot: [0, 0.77, 0] }, { name: "minute", pivot: [0, 0.77, 0] }],
  stopwatch: [{ name: "base", pivot: [0, 0, 0] }, { name: "hour", pivot: [0, 0.47, 0] }, { name: "minute", pivot: [0, 0.47, 0] }],
  phoneBooth: [{ name: "base", pivot: [0, 0, 0] }, { name: "phone", pivot: [0, 0.525, -0.27] }],
  vending: [{ name: "base", pivot: [0, 0, 0] }],
  hourglass: [{ name: "base", pivot: [0, 0.5, 0] }],
  gramophone: [{ name: "base", pivot: [0, 0, 0] }, { name: "record", pivot: [-0.03, 0.25, 0.02] }],
  goldenKey: [{ name: "base", pivot: [0, 0, 0] }, { name: "key", pivot: [0.03, 0.29, 0] }],
  magicLamp: [{ name: "base", pivot: [0, 0, 0] }, { name: "lamp", pivot: [0, 0.12, 0] }, { name: "wisp", pivot: [0.43, 0.42, 0], parent: "lamp" }],
  piano: [{ name: "base", pivot: [0, 0, 0] }, { name: "lid", pivot: [-0.42, 0.63, 0] }],
  carousel: [
    { name: "base", pivot: [0, 0, 0] },
    ...[0, 1, 2, 3].map((k): PieceDef => {
      const a = (k * Math.PI) / 2 + Math.PI / 4;
      return { name: `horse${k}`, pivot: [Math.cos(a) * 0.32, 0.3 + (k % 2) * 0.08, Math.sin(a) * 0.32], parent: "base" };
    }),
  ],
  armillary: [{ name: "base", pivot: [0, 0, 0] }, { name: "sphere", pivot: [0, 0.62, 0] }],
  crown: [{ name: "base", pivot: [0, 0, 0] }, { name: "crown", pivot: [0, 0.16, 0] }],
  goldenRing: [{ name: "base", pivot: [0, 0, 0] }, { name: "ring", pivot: [0, 0.49, 0] }],
  swing: [{ name: "base", pivot: [0, 0, 0] }, { name: "seat", pivot: [0, 0.95, 0] }],
  well: [{ name: "base", pivot: [0, 0, 0] }, { name: "winch", pivot: [0, 0.74, 0] }, { name: "rope", pivot: [0, 0.74, 0] }, { name: "bucket", pivot: [0, 0.5, 0] }],
  bicycle: [{ name: "base", pivot: [0, 0, 0] }, { name: "wheelBack", pivot: [-0.27, 0.2, 0], parent: "base" }, { name: "wheelFront", pivot: [0.27, 0.2, 0], parent: "base" }],
};

const animCache = new Map<string, AnimPart[]>();
/** the pieces of a block that plays an animation of its own parts, or undefined (see ANIM and ANIM_PIECES) */
export function animParts(t: BlockType): AnimPart[] | undefined {
  const pieces = ANIM_PIECES[t.shape];
  const defs = ANIM[t.shape];
  if (!defs && !pieces) return undefined;
  const remap = slotsOf(t);
  const key = `${t.id}|${remap.join(",")}`;
  let parts = animCache.get(key);
  if (!parts && pieces) {
    const keep: { builder?: Builder } = {};
    make(t.shape, t.glyph, remap, true, keep).dispose();
    parts = pieces.map((d) => {
      const geometry = keep.builder!.build(remap, d.name).translate(-d.pivot[0], -d.pivot[1], -d.pivot[2]);
      geometry.computeBoundingSphere();
      geometry.computeBoundingBox();
      return { name: d.name, geometry, pivot: d.pivot, parent: d.parent };
    });
    animCache.set(key, parts);
  }
  if (!parts && defs) {
    parts = defs.map((d) => {
      const b = new Builder();
      d.build(b);
      const geometry = b.build(remap).translate(-d.pivot[0], -d.pivot[1], -d.pivot[2]);
      geometry.computeBoundingSphere();
      geometry.computeBoundingBox();
      return { name: d.name, geometry, pivot: d.pivot, parent: d.parent };
    });
    animCache.set(key, parts);
  }
  return parts;
}

export function disposeShapes(): void {
  for (const g of cache.values()) g.dispose();
  cache.clear();
  for (const parts of animCache.values()) for (const part of parts) part.geometry.dispose();
  animCache.clear();
}

/** for each face slot, the first slot with the same surface: a cube with one material on all sides draws in one call, not three */
function slotsOf(t: BlockType): number[] {
  const keys = t.faces.map((f) => `${f.p}|${f.c}|${f.a ?? ""}`);
  return keys.map((k) => keys.indexOf(k));
}
