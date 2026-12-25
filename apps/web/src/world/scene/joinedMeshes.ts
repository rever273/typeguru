import * as THREE from "three";
import type { BlockType } from "@typeguru/core";
import { plantPose, variesBySite } from "../ambient";
import type { BlockLooks } from "./blockLooks";
import { solid, type Block } from "./blockMap";
import { growDepth } from "../growth";
import { MERGE_REGION_VERTICES, MERGE_VERTICES, mergedMesh, mergeTemplate, pieceVertices, showMerged, writeOut, type Piece, type Pose } from "../mergedParts";

/** 2026-12-23: the one mesh of each region for the kinds that are few in it (the writing of vertices is in mergedParts.ts). */
export class JoinedMeshes {
  /** 2026-12-23: what the kinds that are few in a region leave for its one joined mesh (mergedParts.ts), by group (`type|region`, `type|region|form`) */
  private readonly pieces = new Map<string, Map<string, Piece>>();
  private readonly meshes = new Map<string, THREE.Mesh>();
  private readonly dirty = new Set<string>();
  private light = false;
  private shown = true;
  private shadows = false;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly looks: BlockLooks,
  ) {}

  get size(): number {
    return this.meshes.size;
  }

  /** forgets what a group left for its region's joined mesh */
  drop(region: string, group: string): void {
    const pieces = this.pieces.get(region);
    if (!pieces) return;
    for (const key of [...pieces.keys()])
      if (key === group || key.startsWith(`${group}|`)) {
        pieces.delete(key);
        this.dirty.add(region);
      }
  }

  /**
   * 2026-12-23: hands the blocks of a kind that is few in its region to the region's joined mesh (mergedParts.ts) and returns the template they
   * were written from, whose `rest` still needs a mesh of its own; null: the kind is drawn instanced as a whole. `drawn`: the type as drawn.
   */
  merge(region: string, key: string, drawn: BlockType, t: BlockType, blocks: readonly Block[], shape: THREE.BufferGeometry, light: THREE.BufferGeometry | null): ReturnType<typeof mergeTemplate> {
    // floors and solid cubes darken their corners by instance
    if (t.shape === "floor" || solid(t.id)) return null;
    // pieces on the ground level only (bridges on the sea) cast no shadow, the joined mesh does
    if (!blocks.some((b) => b.y >= 1)) return null;
    if ((shape.getAttribute("position").count + (light?.getAttribute("position").count ?? 0)) * blocks.length > MERGE_VERTICES) return null;
    const full = mergeTemplate(drawn, shape);
    if (!full) return null;
    const far = light && mergeTemplate(drawn, light);
    const count = (full.count + (far?.count ?? 0)) * blocks.length;
    let pieces = this.pieces.get(region);
    if (!pieces) this.pieces.set(region, (pieces = new Map()));
    let taken = 0;
    for (const p of pieces.values()) taken += pieceVertices(p);
    if (taken + count > MERGE_REGION_VERTICES) return null;
    const scale = new THREE.Vector3(1, 1, 1);
    const plants = variesBySite(t.shape);
    const poses = blocks.map((b): Pose => {
      const look = this.looks.of(b, t);
      const turn = (b.rot * Math.PI) / 2 + (plants ? plantPose(b.x, b.z, scale, t.shape) : 0);
      return { x: b.x, y: b.y + look.drop, z: b.z, turn, sx: scale.x, sy: scale.y, sz: scale.z, tint: look.tint };
    });
    const written = writeOut(full, poses);
    pieces.set(key, { always: far ? null : written, near: far ? written : null, far: far ? writeOut(far, poses) : null });
    this.dirty.add(region);
    return full;
  }

  /** the joined meshes of the regions whose pieces changed */
  update(): void {
    for (const region of this.dirty) this.rebuild(region);
    this.dirty.clear();
  }
  private rebuild(region: string): void {
    const old = this.meshes.get(region);
    const pieces = this.pieces.get(region);
    let mesh: THREE.Mesh | undefined;
    if (pieces?.size) {
      mesh = mergedMesh(pieces.values());
      mesh.customDepthMaterial = growDepth("place");
      showMerged(mesh, this.light);
      mesh.receiveShadow = this.shadows;
      mesh.castShadow = this.shadows;
      mesh.visible = this.shown;
      this.scene.add(mesh);
    } else this.pieces.delete(region);
    if (old) {
      this.scene.remove(old);
      old.geometry.dispose();
    }
    if (mesh) this.meshes.set(region, mesh);
    else this.meshes.delete(region);
  }

  /** the heavy pieces change to their light forms and back */
  showLight(on: boolean): void {
    this.light = on;
    for (const mesh of this.meshes.values()) showMerged(mesh, on);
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
    for (const mesh of this.meshes.values()) mesh.geometry.dispose();
    this.meshes.clear();
    this.pieces.clear();
  }
}
