import * as THREE from "three";
import { blockType, cellKey } from "@typeguru/core";
import type { BlockMap } from "./blockMap";
import { materialsOf } from "./blockSurfaces";
import { planDrop } from "../planGhost";
import { shapeGeometry } from "../shapes";

/** Designs tried on the map (TG_013 stage 3) and the community idea's: see-through pictures of whole plans with the marks of their ground. */

const PLAN_TONES = { ok: 0x47d16c, warn: 0xf2c230, bad: 0xff1919, unknown: 0x9aa5b1, yard: 0x7fb8ff } as const;

type PlanTone = keyof typeof PLAN_TONES;
export type DesignSlot = "plan" | "community";
export interface DesignSpec {
  blocks: ReadonlyArray<{ x: number; y: number; z: number; type: string; rot: number }>;
  marks: ReadonlyArray<{ x: number; z: number; tone: PlanTone }>;
  tone: PlanTone;
  /** the type the whole plan has in a cell, when `blocks` is only a part of it */
  wants?: (x: number, y: number, z: number) => string | null | undefined;
}

export class DesignGhosts {
  // A depth pass keeps only the nearest surface of a translucent plan at every pixel.
  private readonly depth = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true, transparent: true });
  // D211: two slots, a design tried or guided and the community idea's, so both can be drawn at once
  private shown = new Map<string, { group: THREE.Group; meshes: THREE.InstancedMesh[] }>();
  private readonly materials = new Map<string, THREE.Material[]>();
  private markGeometry: THREE.BufferGeometry | null = null;
  private markMaterial: THREE.Material | null = null;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly map: BlockMap,
  ) {}

  /**
   * A temporary picture of a design: one instanced mesh per block type, and one for the ground markers. It is not in `cells`, so it is
   * never picked, never counts as occupied and is never synced; `null` (or a new design) frees it. Block shapes and ghost materials
   * are the shared cached ones: only the instance buffers belong to the ghost.
   */
  set(spec: DesignSpec | null, slot: DesignSlot): void {
    const old = this.shown.get(slot);
    if (old) {
      this.scene.remove(old.group);
      for (const m of old.meshes) m.dispose();
      this.shown.delete(slot);
    }
    if (!spec) return;
    const group = new THREE.Group();
    const meshes: THREE.InstancedMesh[] = [];
    const matrix = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const tint = new THREE.Color(spec.tone === "ok" ? 0xdbe9ff : PLAN_TONES[spec.tone]).lerp(new THREE.Color(0xffffff), spec.tone === "bad" ? 0 : 0.35);
    const byType = new Map<string, Array<{ x: number; y: number; z: number; rot: number }>>();
    for (const b of spec.blocks) {
      const list = byType.get(b.type);
      if (list) list.push(b);
      else byType.set(b.type, [b]);
    }
    const drop = planDrop(spec.blocks, (x, y, z) => this.map.cells.get(cellKey(x, y, z))?.type, spec.wants);
    for (const [typeId, list] of byType) {
      const t = blockType(typeId);
      if (!t) continue;
      // a template reads as a template: paler and more see-through than a block that stands (D211); its own materials, the cursor's stay as they are
      let mats = this.materials.get(t.id);
      if (!mats) {
        mats = materialsOf(t).map((m) => {
          const c = m.clone();
          c.transparent = true;
          c.opacity = 0.5;
          c.depthWrite = false;
          const lit = c as THREE.Material & { emissive?: THREE.Color; emissiveIntensity?: number };
          if (lit.emissive) {
            lit.emissive.setHex(0x8fb4e8);
            lit.emissiveIntensity = 0.5;
          }
          return c;
        });
        this.materials.set(t.id, mats);
      }
      const mesh = new THREE.InstancedMesh(shapeGeometry(t), mats, list.length);
      list.forEach((b, i) => {
        quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), (b.rot * Math.PI) / 2);
        matrix.compose(new THREE.Vector3(b.x, b.y + drop({ ...b, type: typeId }), b.z), quat, new THREE.Vector3(1, 1, 1));
        mesh.setMatrixAt(i, matrix);
        mesh.setColorAt(i, tint);
      });
      mesh.instanceMatrix.needsUpdate = true;
      // a plan out of the view is left out (its seventy-odd draws went to the graphics card wherever one looked)
      mesh.computeBoundingSphere();
      const depth = new THREE.InstancedMesh(mesh.geometry, this.depth, list.length);
      depth.instanceMatrix = mesh.instanceMatrix;
      depth.boundingSphere = mesh.boundingSphere;
      depth.renderOrder = 10;
      mesh.renderOrder = 11;
      group.add(depth);
      meshes.push(depth);
      group.add(mesh);
      meshes.push(mesh);
    }
    if (spec.marks.length) {
      this.markGeometry ??= new THREE.BoxGeometry(0.94, 0.04, 0.94);
      this.markMaterial ??= new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.5, depthWrite: false });
      const marks = new THREE.InstancedMesh(this.markGeometry, this.markMaterial, spec.marks.length);
      const colour = new THREE.Color();
      spec.marks.forEach((m, i) => {
        matrix.makeTranslation(m.x, 1.03, m.z);
        marks.setMatrixAt(i, matrix);
        marks.setColorAt(i, colour.setHex(PLAN_TONES[m.tone]));
      });
      marks.instanceMatrix.needsUpdate = true;
      marks.computeBoundingSphere();
      group.add(marks);
      meshes.push(marks);
    }
    this.scene.add(group);
    this.shown.set(slot, { group, meshes });
  }

  dispose(): void {
    this.set(null, "plan");
    this.set(null, "community");
    this.depth.dispose();
    this.markGeometry?.dispose();
    this.markMaterial?.dispose();
    for (const mats of this.materials.values()) for (const m of mats) m.dispose();
  }
}
