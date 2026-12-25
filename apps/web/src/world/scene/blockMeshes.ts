import * as THREE from "three";
import { blockType, type BlockType } from "@typeguru/core";
import { cornerLight, hasTufts, plantPose, variesBySite } from "../ambient";
import type { BlockLooks } from "./blockLooks";
import { groupOf, REGION, solid, type Block, type BlockMap } from "./blockMap";
import { instanceBytes, materialsOf } from "./blockSurfaces";
import type { Corner } from "../corners";
import { fittedType, isFitted } from "../fittedPieces";
import { isFlatForm } from "../flatForms";
import { GrassTufts } from "./grassTufts";
import { growDepth } from "../growth";
import { JoinedMeshes } from "./joinedMeshes";
import { layeredParts } from "../layeredParts";
import type { mergeTemplate } from "../mergedParts";
import { portalRects, type Portal } from "../portals";
import { cornerGeometry, farGeometry, flatFormGeometry, plainCubeGeometry, shapeGeometry } from "../shapes";
import { cubeMaterial, layeredSurface, surfaceLayer } from "../textures";

/**
 * The meshes of the real blocks, one InstancedMesh per block type and region (see groupOf), with their own ones for the solid cubes of a region,
 * for corner and fitted pieces, for the kinds few in a region (joinedMeshes.ts) and for grass tufts. A group is rebuilt whole when a look in it
 * changed (blockLooks.ts); the far view is farView.ts.
 */

/** up to this many dirty meshes are rebuilt in one frame whatever it takes (one edit touches fewer): a build never shows half done */
const REBUILD_AT_ONCE = 16;
/** more dirty meshes (a loaded area) are rebuilt over several frames, nearest the view first, about this long per frame */
export const REBUILD_BUDGET_MS = 6;

export class BlockMeshes {
  private readonly meshes = new Map<string, { mesh: THREE.InstancedMesh; ids: number[]; tall: boolean; merged: boolean; forms?: Record<"near" | "far", THREE.BufferGeometry> }>();
  private readonly joined: JoinedMeshes;
  /** the heavy pieces are drawn in their light forms now */
  private lightForms = false;
  /** Corner pieces and buried terrain, one mesh per region, type and form (`group|form`). */
  private readonly parts = new Map<string, THREE.InstancedMesh>();
  private readonly tufts: GrassTufts;
  /** the solid cubes of a region drawn by its one cube mesh, by group (`type|region`, `type|region|buried`) */
  private readonly cubeLists = new Map<string, Map<string, Block[]>>();
  /** one mesh per region for all its solid cubes (see cubeMaterial) */
  private readonly cubeMeshes = new Map<string, { mesh: THREE.InstancedMesh; tall: boolean }>();
  private readonly cubesDirty = new Set<string>();
  /** the top and side layers of a cube type (`type|buried`) */
  private readonly surfaces = new Map<string, readonly [number, number]>();
  private readonly layeredTypes = new Map<string, boolean>();
  /** a loaded area is being rebuilt in slices (see update) */
  slicing = false;
  /** the real blocks are on screen */
  shown = true;
  /** the beautiful look: the meshes throw and take the sun's shadows */
  private shadows = false;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly map: BlockMap,
    private readonly looks: BlockLooks,
  ) {
    this.joined = new JoinedMeshes(scene, looks);
    this.tufts = new GrassTufts(scene, looks);
  }

  get size(): number {
    return this.meshes.size + this.parts.size + this.cubeMeshes.size + this.joined.size;
  }
  /** instances drawn after hiding the blocks enclosed on all sides (the joined pieces of a region count as one) */
  get drawn(): number {
    let n = this.joined.size;
    for (const { mesh } of this.meshes.values()) n += mesh.count;
    for (const mesh of this.parts.values()) n += mesh.count;
    for (const { mesh } of this.cubeMeshes.values()) n += mesh.count;
    return n;
  }

  /** a shown block took another id: its mesh stays */
  rekey(b: Block, from: number, to: number): void {
    const entry = this.meshes.get(groupOf(b));
    const i = entry ? entry.ids.indexOf(from) : -1;
    if (i >= 0) entry!.ids[i] = to;
  }

  /** rebuilds the meshes that are out of date and returns the time it took; `slicing` tells that some wait for the next frame */
  update(target: { x: number; z: number }): number {
    const t0 = performance.now();
    const queue = [...this.looks.dirty];
    // a loaded area dirties many meshes at once: rebuilt in slices, nearest the view first, so a weak device keeps drawing frames
    // instead of freezing for the whole area (its last few meshes too); an edit (a few meshes) is rebuilt whole in its frame
    const sliced = this.slicing || queue.length > REBUILD_AT_ONCE;
    if (sliced) {
      const cx = target.x / REGION - 0.5;
      const cz = target.z / REGION - 0.5;
      const away = new Map(
        queue.map((group) => {
          const [rx = 0, rz = 0] = group.slice(group.indexOf("|") + 1).split(":").map(Number);
          return [group, (rx - cx) ** 2 + (rz - cz) ** 2];
        }),
      );
      queue.sort((a, b) => away.get(a)! - away.get(b)!);
    }
    for (const group of queue) {
      this.rebuild(group);
      this.looks.dirty.delete(group);
      if (sliced && performance.now() - t0 > REBUILD_BUDGET_MS) break;
    }
    // the region cube meshes whose type groups changed, once each (a region's types may all have changed in this slice)
    for (const region of this.cubesDirty) this.rebuildCubes(region);
    this.cubesDirty.clear();
    this.joined.update();
    this.slicing = sliced && this.looks.dirty.size > 0;
    return performance.now() - t0;
  }

  private rebuild(group: string): void {
    const type = group.slice(0, group.indexOf("|"));
    const t = blockType(type);
    const set = this.map.byGroup.get(group);
    let entry = this.meshes.get(group);
    const shown = t && set ? [...set].filter((b) => !this.looks.of(b, t).hidden) : [];
    if (t && hasTufts(t)) this.tufts.rebuild(group, t, shown);
    // D162: roof pieces and stairs at a corner are drawn by their own corner meshes; a solid cap hides the turf (the block keeps its
    // type and geometry for editing). Which one a block is comes from its look.
    const forms = new Map<string, Block[]>();
    const plain: Block[] = [];
    for (const b of shown) {
      const form = this.looks.of(b, t!).form;
      if (!form) plain.push(b);
      else {
        const list = forms.get(form);
        if (list) list.push(b);
        else forms.set(form, [b]);
      }
    }
    const region = group.slice(group.indexOf("|") + 1);
    this.joined.drop(region, group);
    // the plain and buried solid cubes go to the region's one cube mesh when all their surfaces can be layers (see cubeMaterial)
    if (t && this.layered(t)) {
      let lists = this.cubeLists.get(region);
      if (!lists) this.cubeLists.set(region, (lists = new Map()));
      const buried = forms.get("buried");
      forms.delete("buried");
      if (plain.length) lists.set(group, plain.splice(0));
      else lists.delete(group);
      if (buried) lists.set(`${group}|buried`, buried);
      else lists.delete(`${group}|buried`);
      this.cubesDirty.add(region);
    }
    for (const [key, mesh] of this.parts) {
      if (!key.startsWith(`${group}|`) || forms.has(key.slice(group.length + 1))) continue;
      this.scene.remove(mesh);
      mesh.dispose();
      this.parts.delete(key);
    }
    for (const [form, blocks] of forms) {
      const key = `${group}|${form}`;
      let mesh = this.parts.get(key);
      const own = isFitted(form) ? fittedType(t!, form) : t!;
      const [kind, side] = form.split(":") as [Corner["kind"], string];
      const geometry = form === "buried" || own !== t ? shapeGeometry(own) : isFlatForm(form) ? flatFormGeometry(t!, form) : cornerGeometry(t!, kind, Number(side) as 1 | -1);
      const joined = form === "buried" ? null : this.joined.merge(region, key, own, t!, blocks, geometry, null);
      if (mesh && (!!joined !== !!mesh.userData.merged || (joined && !joined.rest) || mesh.instanceMatrix.count < blocks.length)) {
        this.scene.remove(mesh);
        mesh.dispose();
        this.parts.delete(key);
        mesh = undefined;
      }
      if (joined && !joined.rest) continue;
      if (!mesh && joined?.rest) this.parts.set(key, (mesh = this.restMesh(own, joined.rest, blocks.length)));
      if (!mesh) {
        // buried turf is one surface of earth all round: it keeps its own materials
        const [shape, materials] = form === "buried" ? [geometry, materialsOf(t!, true, true)] : layeredParts(own, geometry, materialsOf(own, false, own.shape === "floor"), own.shape === "floor");
        mesh = new THREE.InstancedMesh(shape, materials, Math.max(8, 2 ** Math.ceil(Math.log2(blocks.length * 1.25))));
        this.parts.set(key, mesh);
        this.scene.add(mesh);
      }
      this.fill(mesh, blocks, t!);
    }
    if (!t || plain.length === 0) {
      if (entry) {
        this.scene.remove(entry.mesh);
        entry.mesh.dispose();
        this.meshes.delete(group);
      }
      if (set && set.size === 0) this.map.byGroup.delete(group);
      return;
    }
    const portals = type === "magic_portal" ? portalRects(plain) : undefined;
    const instances = portals ? [...portals.keys()] : plain;
    const light = farGeometry(t);
    const joined = portals ? null : this.joined.merge(region, group, t, t, plain, shapeGeometry(t), light);
    if (joined && !joined.rest) {
      if (entry) {
        this.scene.remove(entry.mesh);
        entry.mesh.dispose();
        this.meshes.delete(group);
      }
      return;
    }
    if (!entry || entry.merged !== !!joined || entry.mesh.instanceMatrix.count < instances.length) {
      if (entry) {
        this.scene.remove(entry.mesh);
        entry.mesh.dispose();
      }
      if (joined?.rest) entry = { mesh: this.restMesh(t, joined.rest, instances.length), ids: [], tall: false, merged: true };
      else {
        const capacity = Math.max(8, 2 ** Math.ceil(Math.log2(instances.length * 1.25)));
        const corners = solid(t.id) || t.shape === "floor";
        // a solid cube left here has a surface with a shader of its own: its materials are used as they are
        const own = materialsOf(t, false, corners);
        const [shape, materials] = solid(t.id) ? [shapeGeometry(t), own] : layeredParts(t, shapeGeometry(t), own, corners);
        const mesh = new THREE.InstancedMesh(shape, materials, capacity);
        entry = { mesh, ids: [], tall: false, merged: false };
        // the light form has the same surfaces, so the mesh keeps its materials
        if (light) entry.forms = { near: shape, far: layeredParts(t, light, own, corners)[0] };
        this.scene.add(mesh);
      }
      this.meshes.set(group, entry);
    }
    // measured (fill) with the full form
    if (entry.forms) entry.mesh.geometry = entry.forms.near;
    entry.ids = instances.map((b) => b.id);
    entry.tall = this.fill(entry.mesh, instances, t, portals);
    if (entry.forms && this.lightForms) entry.mesh.geometry = entry.forms.far;
  }

  /** the mesh of the surfaces the joined mesh cannot draw */
  private restMesh(t: BlockType, rest: NonNullable<NonNullable<ReturnType<typeof mergeTemplate>>["rest"]>, count: number): THREE.InstancedMesh {
    const own = materialsOf(t);
    const mesh = new THREE.InstancedMesh(rest.geometry, rest.faces.map((i) => own[i]!), Math.max(8, 2 ** Math.ceil(Math.log2(count * 1.25))));
    mesh.userData.merged = true;
    this.scene.add(mesh);
    return mesh;
  }

  /** a solid cube whose surfaces (and buried turf's earth) can all be layers of the region cube mesh */
  private layered(t: BlockType): boolean {
    let v = this.layeredTypes.get(t.id);
    if (v === undefined) {
      const turf = t.faces[1]?.p === "grassSide";
      v = t.shape === "cube" && solid(t.id) && t.faces.length > 0 && t.faces.every(layeredSurface) && (!turf || layeredSurface({ p: "dirt", c: t.faces[1]!.c }));
      this.layeredTypes.set(t.id, v);
    }
    return v;
  }

  /** the top and side layers of a cube type, or of its buried turf (earth all round); +0.5 on a turf side (see cubeMaterial) */
  private surfacesOf(t: BlockType, buried: boolean): readonly [number, number] {
    const key = `${t.id}|${buried}`;
    let s = this.surfaces.get(key);
    if (!s) {
      if (buried) {
        const earth = surfaceLayer({ p: "dirt", c: t.faces[1]!.c });
        s = [earth, earth];
      } else {
        // the cube's slots: the top is the first surface, the sides (and the never seen bottom) the second (shapes.ts cubeSlots)
        const side = t.faces[1] ?? t.faces[0]!;
        s = [surfaceLayer(t.faces[0]!), surfaceLayer(side) + (side.p === "grassSide" ? 0.5 : 0)];
      }
      this.surfaces.set(key, s);
    }
    return s;
  }

  /** the region's one mesh for its solid cubes of every type, from the lists its type groups left (see rebuild) */
  private rebuildCubes(region: string): void {
    const lists = this.cubeLists.get(region);
    let entry = this.cubeMeshes.get(region);
    const blocks: Block[] = [];
    const layers: number[] = [];
    let first: BlockType | undefined;
    for (const [key, list] of lists ?? []) {
      const t = blockType(key.slice(0, key.indexOf("|")));
      if (!t) continue;
      first ??= t;
      const [top, side] = this.surfacesOf(t, key.endsWith("|buried"));
      for (const b of list) {
        blocks.push(b);
        layers.push(top, side);
      }
    }
    if (!first || blocks.length === 0) {
      if (entry) {
        this.scene.remove(entry.mesh);
        entry.mesh.dispose();
        this.cubeMeshes.delete(region);
      }
      this.cubeLists.delete(region);
      return;
    }
    if (!entry || entry.mesh.instanceMatrix.count < blocks.length) {
      if (entry) {
        this.scene.remove(entry.mesh);
        entry.mesh.dispose();
      }
      const capacity = Math.max(8, 2 ** Math.ceil(Math.log2(blocks.length * 1.25)));
      const mesh = new THREE.InstancedMesh(plainCubeGeometry(), cubeMaterial(), capacity);
      // the mesh's own geometry (instanceBytes clones it once) carries the layers of each instance
      instanceBytes(mesh, "skyCorners");
      mesh.geometry.setAttribute("surface", new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2));
      entry = { mesh, tall: false };
      this.cubeMeshes.set(region, entry);
      this.scene.add(mesh);
    }
    entry.tall = this.fill(entry.mesh, blocks, first);
    const surface = entry.mesh.geometry.getAttribute("surface") as THREE.InstancedBufferAttribute;
    (surface.array as Float32Array).set(layers);
    surface.clearUpdateRanges();
    surface.addUpdateRange(0, layers.length);
    surface.needsUpdate = true;
  }

  /** places the instances of a mesh and shades them; true when one stands above the ground level (it casts a shadow) */
  private fill(mesh: THREE.InstancedMesh, blocks: Block[], t: BlockType, portals?: Map<Block, Portal>): boolean {
    // everything that depends on the neighbours comes from the kept looks (blockLooks.ts); only the place and turn are worked out here
    const field = t.faces[0]?.p === "rockfield" ? instanceBytes(mesh, "fieldMask") : null;
    const corners = solid(t.id) || t.shape === "floor" ? instanceBytes(mesh, "skyCorners") : null;
    if (!mesh.instanceColor) mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    const colours = mesh.instanceColor!.array as Float32Array;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const scale = new THREE.Vector3(1, 1, 1);
    const p = new THREE.Vector3();
    const plants = variesBySite(t.shape);
    let [x0, y0, z0, x1, y1, z1, grow] = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity, 1];
    // the ground level casts no useful shadow (only onto the sea): its meshes skip the shadow pass, the most numerous blocks
    let tall = false;
    blocks.forEach((b, i) => {
      // a region cube mesh holds blocks of several types: each look is its own type's
      const look = this.looks.of(b, b.type === t.id ? t : blockType(b.type)!);
      q.setFromAxisAngle(up, (b.rot * Math.PI) / 2 + (plants ? plantPose(b.x, b.z, scale, t.shape) : 0));
      const y = b.y + look.drop;
      p.set(b.x, y, b.z);
      if (portals) {
        const rect = portals.get(b)!;
        p.set(rect.x, y, rect.z);
        scale.set(rect.width, rect.height, 1);
        if (rect.height > 1) tall = true;
      }
      m.compose(p, q, scale);
      mesh.setMatrixAt(i, m);
      if (p.x < x0) x0 = p.x;
      if (p.x > x1) x1 = p.x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (p.z < z0) z0 = p.z;
      if (p.z > z1) z1 = p.z;
      grow = Math.max(grow, scale.x, scale.y, scale.z);
      if (b.y >= 1) tall = true;
      colours[i * 3] = colours[i * 3 + 1] = colours[i * 3 + 2] = look.tint;
      field?.setX(i, look.field);
      if (corners) {
        const light = cornerLight[look.sky & 255]!;
        const warm = look.sky >> 8;
        // Sky visibility never falls below 0.54. Zero marks a corner lit from above.
        corners.setXYZW(i, warm & 1 ? 0 : light[0], warm & 2 ? 0 : light[1],
          warm & 4 ? 0 : light[2], warm & 8 ? 0 : light[3]);
      }
    });
    const n = blocks.length;
    // only the instances in use go to the graphics card, not the whole capacity
    const used: Array<[THREE.BufferAttribute | null, number]> = [[mesh.instanceMatrix, 16], [mesh.instanceColor!, 3], [field as THREE.BufferAttribute | null, 1], [corners as THREE.BufferAttribute | null, 4]];
    for (const [attribute, size] of used) {
      if (!attribute) continue;
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, n * size);
      attribute.needsUpdate = true;
    }
    mesh.customDepthMaterial ??= growDepth("instance");
    mesh.receiveShadow = this.shadows;
    mesh.castShadow = tall && this.shadows;
    mesh.count = n;
    // bounds of this region's instances (the renderer leaves out regions the camera does not see): the box of their places, widened by
    // the reach of the shape from its own origin (any turn, the largest plant scale), instead of measuring every instance again
    const g = mesh.geometry;
    if (!g.boundingSphere) g.computeBoundingSphere();
    const reach = (g.boundingSphere!.center.length() + g.boundingSphere!.radius) * grow;
    const sphere = (mesh.boundingSphere ??= new THREE.Sphere());
    sphere.center.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    sphere.radius = Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + reach;
    return tall;
  }

  /** the heavy pieces change to their light forms and back: only which vertices are drawn, nothing is built */
  showLight(on: boolean): void {
    if (on === this.lightForms) return;
    this.lightForms = on;
    for (const { mesh, forms } of this.meshes.values()) if (forms) mesh.geometry = on ? forms.far : forms.near;
    this.joined.showLight(on);
  }
  showTufts(on: boolean): void {
    this.tufts.show(on);
  }
  show(on: boolean): void {
    this.shown = on;
    for (const { mesh } of this.meshes.values()) mesh.visible = on;
    for (const mesh of this.parts.values()) mesh.visible = on;
    for (const { mesh } of this.cubeMeshes.values()) mesh.visible = on;
    this.joined.show(on);
  }
  setShadows(on: boolean): void {
    this.shadows = on;
    for (const { mesh, tall } of this.meshes.values()) {
      mesh.receiveShadow = on;
      mesh.castShadow = on && tall;
    }
    this.tufts.setShadows(on);
    for (const mesh of this.parts.values()) {
      mesh.receiveShadow = on;
      mesh.castShadow = on;
    }
    this.joined.setShadows(on);
    for (const { mesh, tall } of this.cubeMeshes.values()) {
      mesh.receiveShadow = on;
      mesh.castShadow = on && tall;
    }
  }

  dispose(): void {
    for (const { mesh } of this.meshes.values()) mesh.dispose();
    this.meshes.clear();
    this.tufts.dispose();
    for (const mesh of this.parts.values()) mesh.dispose();
    for (const { mesh } of this.cubeMeshes.values()) mesh.dispose();
    this.cubeMeshes.clear();
    this.joined.dispose();
    this.parts.clear();
  }
}
