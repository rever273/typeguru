import * as THREE from "three";
import { chunkKey, WORLD } from "@typeguru/core";
import { REGION, regionOf, type Block, type BlockMap } from "./blockMap";
import { REBUILD_BUDGET_MS } from "./blockMeshes";
import { growDepth } from "../growth";
import { disposeOverview, overviewMesh } from "../overview";

/** The far view on the map: one mesh of coloured columns per region (built by overview.ts), rebuilt only while it is wanted. */
export class FarView {
  /** the far view (overview.ts): one mesh of coloured columns per region, by `rx:rz` */
  private readonly meshes = new Map<string, THREE.Mesh>();
  /** regions whose blocks changed since their overview mesh was built */
  readonly dirty = new Set<string>();
  /** zoomed far out: the overview is wanted */
  wanted = false;
  /** the columns are on screen (with the real blocks while one replaces the other) */
  shown = false;
  private shadows = false;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly map: BlockMap,
  ) {}

  get size(): number {
    return this.meshes.size;
  }

  touch(b: Block): void {
    this.dirty.add(regionOf(b));
  }

  /** rebuilds the far view's dirty regions, nearest the view first, about REBUILD_BUDGET_MS per frame; returns the time it took */
  update(target: { x: number; z: number }): number {
    const t0 = performance.now();
    const cx = target.x / REGION - 0.5;
    const cz = target.z / REGION - 0.5;
    const queue = [...this.dirty].map((key) => {
      const [rx = 0, rz = 0] = key.split(":").map(Number);
      return { key, rx, rz, d: (rx - cx) ** 2 + (rz - cz) ** 2 };
    });
    queue.sort((a, b) => a.d - b.d);
    const per = REGION / WORLD.chunk;
    for (const { key, rx, rz } of queue) {
      const blocks: Block[] = [];
      for (let i = 0; i < per; i++)
        for (let j = 0; j < per; j++) for (const b of this.map.byChunk.get(chunkKey(rx * per + i, rz * per + j)) ?? []) blocks.push(b);
      const old = this.meshes.get(key);
      if (old) {
        this.scene.remove(old);
        disposeOverview(old);
        this.meshes.delete(key);
      }
      const mesh = overviewMesh(rx, rz, blocks);
      if (mesh) {
        mesh.visible = this.shown;
        mesh.customDepthMaterial = growDepth("columns");
        mesh.receiveShadow = mesh.castShadow = this.shadows;
        this.meshes.set(key, mesh);
        this.scene.add(mesh);
      }
      this.dirty.delete(key);
      if (performance.now() - t0 > REBUILD_BUDGET_MS) break;
    }
    return performance.now() - t0;
  }

  show(on: boolean): void {
    this.shown = on;
    for (const mesh of this.meshes.values()) mesh.visible = on;
  }
  setShadows(on: boolean): void {
    this.shadows = on;
    for (const mesh of this.meshes.values()) mesh.receiveShadow = mesh.castShadow = on;
  }

  dispose(): void {
    for (const mesh of this.meshes.values()) disposeOverview(mesh);
    this.meshes.clear();
  }
}
