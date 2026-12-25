import * as THREE from "three";
import { cellKey } from "@typeguru/core";
import { materialsOf } from "./blockSurfaces";
import type { Hover } from "./pickBlock";
import { buildPlaque, buildTree, disposeTreeShapes, type PlaqueStyleId, type TreeSpecies } from "../trees";

/** What the homes in view show besides their blocks: plot outlines, planted trees and the cells for one, name plaques. Each set is replaced as a whole. */
export class HomeSites {
  /** TG_013 stage 4: the outlines of protected home plots in view (own: gold, others: pale); one line mesh, replaced as a whole */
  private plotLines: THREE.LineSegments | null = null;
  /** TG_013 stage 6: planted trees in view, the tree being chosen, and the cells it may be planted in; each set is replaced as a whole */
  private treeGroup: THREE.Group | null = null;
  private treeBounds: { object: THREE.Object3D; box: THREE.Box3 }[] = [];
  /** the ground cells the planted trees stand on */
  readonly planted = new Set<string>();
  private spotGroup: THREE.Group | null = null;
  private spotRing: THREE.BufferGeometry | null = null;
  /** TG_013 stage 7: the name plaques of completed homes in view, replaced as a whole */
  private plaqueGroup: THREE.Group | null = null;

  constructor(private readonly scene: THREE.Scene) {}

  setPlots(plots: ReadonlyArray<{ x0: number; z0: number; x1: number; z1: number; own: boolean }>): void {
    if (this.plotLines) {
      this.scene.remove(this.plotLines);
      this.plotLines.geometry.dispose();
      (this.plotLines.material as THREE.Material).dispose();
      this.plotLines = null;
    }
    if (plots.length) {
      const pos: number[] = [];
      const col: number[] = [];
      const gold = new THREE.Color(0xffd54a);
      const pale = new THREE.Color(0xcfe3ff);
      for (const p of plots) {
        const [a, b, c, d] = [p.x0 - 0.5, p.z0 - 0.5, p.x1 + 0.5, p.z1 + 0.5];
        const y = 1.06;
        pos.push(a, y, b, c, y, b, c, y, b, c, y, d, c, y, d, a, y, d, a, y, d, a, y, b);
        const colour = p.own ? gold : pale;
        for (let i = 0; i < 8; i++) col.push(colour.r, colour.g, colour.b);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
      this.plotLines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85 }));
      this.plotLines.frustumCulled = false;
      this.scene.add(this.plotLines);
    }
  }

  setTrees(trees: ReadonlyArray<{ species: TreeSpecies; stage: number; x: number; z: number; ghost?: boolean }>): void {
    if (this.treeGroup) this.scene.remove(this.treeGroup);
    this.treeGroup = null;
    this.treeBounds = [];
    this.planted.clear();
    if (trees.length) {
      const group = new THREE.Group();
      for (const t of trees) {
        const tree = buildTree(t.species, t.stage, t.x, t.z, !!t.ghost, type => materialsOf(type));
        if (!t.ghost) {
          this.treeBounds.push({ object: tree, box: new THREE.Box3().setFromObject(tree) });
          this.planted.add(cellKey(t.x, 0, t.z));
          tree.traverse(node => { node.userData.homeTree = { x: t.x, z: t.z }; });
        }
        group.add(tree);
      }
      this.treeGroup = group;
      this.scene.add(group);
    }
  }

  setTreeSpots(spots: ReadonlyArray<{ x: number; z: number; chosen: boolean }>): void {
    if (this.spotGroup) {
      this.scene.remove(this.spotGroup);
      for (const m of this.spotGroup.children as THREE.Mesh[]) (m.material as THREE.Material).dispose();
    }
    this.spotGroup = null;
    if (spots.length) {
      const group = new THREE.Group();
      const ring = (this.spotRing ??= new THREE.RingGeometry(0.28, 0.42, 20).rotateX(-Math.PI / 2));
      for (const p of spots) {
        const m = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({ color: p.chosen ? 0xffd54a : 0x7fe08a, transparent: true, opacity: 0.9, depthTest: false }));
        m.position.set(p.x, 1.08, p.z);
        m.renderOrder = 5;
        group.add(m);
      }
      this.spotGroup = group;
      this.scene.add(group);
    }
  }

  setPlaques(plaques: ReadonlyArray<{ x: number; y: number; z: number; rot: number; style: PlaqueStyleId }>): void {
    if (this.plaqueGroup) this.scene.remove(this.plaqueGroup);
    this.plaqueGroup = null;
    if (plaques.length) {
      const group = new THREE.Group();
      for (const p of plaques) group.add(buildPlaque(p.style, p.x, p.y, p.z, p.rot));
      this.plaqueGroup = group;
      this.scene.add(group);
    }
  }

  /** the planted tree the ray of `raycaster` meets before the block it hit. Skip detailed geometry outside the tree bounds. */
  pickTree(raycaster: THREE.Raycaster, hit: Hover): { x: number; z: number } | undefined {
    if (!this.treeGroup) return;
    const ray = raycaster.ray;
    let closest = Infinity;
    let tree: { x: number; z: number } | undefined;
    for (const {object, box} of this.treeBounds) {
      if (!ray.intersectsBox(box)) continue;
      const first = raycaster.intersectObject(object, true)[0];
      if (first && first.distance < closest) {
        closest = first.distance;
        tree = first.object.userData.homeTree;
      }
    }
    if (!tree || hit?.kind !== "block") return tree;
    const b = hit.block;
    const front = ray.intersectBox(new THREE.Box3(
      new THREE.Vector3(b.x - .5, b.y, b.z - .5), new THREE.Vector3(b.x + .5, b.y + 1, b.z + .5)
    ), new THREE.Vector3());
    return !front || closest <= front.distanceTo(ray.origin) + .01 ? tree : undefined;
  }

  dispose(): void {
    this.setPlots([]);
    this.setTrees([]);
    this.setPlaques([]);
    this.setTreeSpots([]);
    this.spotRing?.dispose();
    disposeTreeShapes();
  }
}
