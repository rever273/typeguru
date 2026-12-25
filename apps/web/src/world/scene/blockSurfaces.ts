import * as THREE from "three";
import { cellKey, type BlockType } from "@typeguru/core";
import { SIDES, type Block } from "./blockMap";
import { motionOf } from "../sky";
import { faceMaterial } from "../textures";

/** The materials of a block type and the bytes an instanced mesh keeps for each block: used by the map, the previews and the palette's pictures. */

/** the materials of a type's surfaces; `buried`: turf under a solid cap, earth all round */
export function materialsOf(t: BlockType, buried = false, corners = false): THREE.Material[] {
  if (buried) {
    const earth = faceMaterial({ p: "dirt", c: t.faces[1]!.c }, corners);
    return [earth, earth, earth];
  }
  // plants sway, boats rock and a few moving parts (a torch's flame, sails, wheels, glows) move in their own material variant (sky.ts)
  return t.faces.map((f, i) => faceMaterial(f, corners, motionOf(t.shape, i, f.p)));
}

// Region-local attributes must not leak into the shared catalogue geometry.
export function instanceBytes(mesh: THREE.InstancedMesh, name: "fieldMask" | "skyCorners") {
  const size = name === "skyCorners" ? 4 : 1;
  const existing = mesh.geometry.getAttribute(name);
  if (existing) return existing;
  if (!mesh.geometry.getAttribute("fieldMask") && !mesh.geometry.getAttribute("skyCorners")) {
    const geometry = mesh.geometry.clone();
    mesh.geometry = geometry;
    mesh.addEventListener("dispose", () => geometry.dispose());
  }
  const attribute = new THREE.InstancedBufferAttribute(new Uint8Array(mesh.instanceMatrix.count * size), size, size === 4);
  mesh.geometry.setAttribute(name, attribute);
  return attribute;
}

// Internal walls can leak a dark line between level tiles under multisampling.
// One byte per instance, in SIDES order, avoids splitting a region into separate meshes.
export function fieldFaces(mesh: THREE.InstancedMesh, blocks: readonly Pick<Block, "x" | "y" | "z" | "type">[], cells: ReadonlyMap<string, { type: string }>): void {
  const mask = instanceBytes(mesh, "fieldMask");
  blocks.forEach((b, i) => {
    let bits = 0;
    for (let j = 0; j < SIDES.length; j++) {
      const [dx, dy, dz] = SIDES[j]!;
      if (cells.get(cellKey(b.x + dx, b.y + dy, b.z + dz))?.type === b.type) bits |= 1 << j;
    }
    mask.setX(i, bits);
  });
  mask.needsUpdate = true;
}
