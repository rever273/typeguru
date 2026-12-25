import * as THREE from "three";
import { blockType, cellKey } from "@typeguru/core";
import { plantPose, variesBySite } from "../ambient";
import type { BlockMap } from "./blockMap";
import { materialsOf } from "./blockSurfaces";
import { cornerOf, turnsCorners } from "../corners";
import { fitOf, fittedType } from "../fittedPieces";
import { flatFormOf } from "../flatForms";
import { cornerGeometry, flatFormGeometry, shapeGeometry } from "../shapes";

/** The preview under the pointer: the block that would be built, see-through, or the red box of one to be removed, with an outline. */

export interface Ghost {
  x: number;
  y: number;
  z: number;
  /** the block that would be built (absent: an outline only) */
  type?: string;
  rot: number;
  tone: "ok" | "bad" | "destroy";
}

const TONES = { ok: 0x47d16c, bad: 0xff1919, destroy: 0xff3b30 } as const;

export class BuildGhost {
  private readonly group = new THREE.Group();
  private readonly line: THREE.LineSegments;
  private mesh: THREE.Mesh | null = null;
  private destroyMesh: THREE.Mesh | null = null;
  private readonly materials = new Map<string, THREE.Material[]>();

  constructor(
    scene: THREE.Scene,
    private readonly map: BlockMap,
  ) {
    this.line = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1.04, 1.04, 1.04)), new THREE.LineBasicMaterial({ color: TONES.ok }));
    this.line.position.y = 0.5;
    this.group.add(this.line);
    this.group.visible = false;
    scene.add(this.group);
  }

  /** false: nothing changed on screen */
  set(g: Ghost | null): boolean {
    if (!g) {
      const shown = this.group.visible;
      this.group.visible = false;
      return shown;
    }
    this.group.visible = true;
    // D162: on a pavement the piece shows where it will rest; a removal shows the block where it is drawn
    const shownType = g.type ?? this.map.cells.get(cellKey(g.x, g.y, g.z))?.type ?? "";
    this.group.position.set(g.x, g.y + this.map.drop({ ...g, type: shownType }), g.z);
    this.group.rotation.y = (g.rot * Math.PI) / 2;
    (this.line.material as THREE.LineBasicMaterial).color.setHex(TONES[g.tone]);
    const t = g.type ? blockType(g.type) : undefined;
    if (this.mesh) {
      this.group.remove(this.mesh);
      this.mesh = null;
    }
    if (this.destroyMesh) this.group.remove(this.destroyMesh);
    if (t && g.tone !== "destroy") {
      const fit = fitOf({ x: g.x, y: g.y, z: g.z, type: t.id, rot: g.rot }, this.map.blockAt);
      const own = fit ? fittedType(t, fit) : t;
      let mats = this.materials.get(`${t.id}|${fit}`);
      if (!mats) {
        mats = materialsOf(own).map((m) => {
          const c = m.clone();
          c.transparent = true;
          c.opacity = 0.62;
          c.depthWrite = false;
          return c;
        });
        this.materials.set(`${t.id}|${fit}`, mats);
      }
      // D162: a roof piece or stairs shows the corner it would make
      const corner = turnsCorners(t.id) ? cornerOf({ x: g.x, y: g.y, z: g.z, type: t.id, rot: g.rot }, this.map.blockAt) : null;
      const flat = t.shape === "floor" ? flatFormOf({ x: g.x, y: g.y, z: g.z, type: t.id, rot: g.rot }, this.map.blockAt) : "";
      this.mesh = new THREE.Mesh(corner ? cornerGeometry(t, corner.kind, corner.side) : flat ? flatFormGeometry(t, flat) : shapeGeometry(own), mats);
      if (variesBySite(t.shape)) this.mesh.rotation.y = plantPose(g.x, g.z, this.mesh.scale, t.shape);
      this.group.add(this.mesh);
    } else if (g.tone === "destroy") {
      this.destroyMesh ??= new THREE.Mesh(new THREE.BoxGeometry(1.03, 1.03, 1.03).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ color: TONES.destroy, transparent: true, opacity: 0.28, depthWrite: false }));
      this.group.add(this.destroyMesh);
    }
    return true;
  }

  dispose(): void {
    for (const mats of this.materials.values()) for (const m of mats) m.dispose();
    if (this.destroyMesh) {
      this.destroyMesh.geometry.dispose();
      (this.destroyMesh.material as THREE.Material).dispose();
    }
    this.line.geometry.dispose();
    (this.line.material as THREE.Material).dispose();
  }
}
