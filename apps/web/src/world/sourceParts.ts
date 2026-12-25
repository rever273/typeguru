// What is made once from a shape's geometry and its surfaces (layeredParts.ts, mergedParts.ts), and the copy of some of its groups.
import * as THREE from "three";
import type { BlockType } from "@typeguru/core";

/** keeps what `make` returns by source geometry and surfaces; the made geometries go when their source does (shapes.ts disposeShapes) */
export function perSource<T>(make: (t: BlockType, source: THREE.BufferGeometry) => T | null, geometryOf: (made: T) => THREE.BufferGeometry | undefined) {
  const cache = new WeakMap<THREE.BufferGeometry, Map<string, T | null>>();
  return (t: BlockType, source: THREE.BufferGeometry): T | null => {
    let byType = cache.get(source);
    if (!byType) {
      cache.set(source, (byType = new Map()));
      const all = byType;
      const drop = () => {
        source.removeEventListener("dispose", drop);
        for (const one of all.values()) if (one) geometryOf(one)?.dispose();
        cache.delete(source);
      };
      source.addEventListener("dispose", drop);
    }
    // pieces of one shape share a geometry but not their surfaces
    const key = `${t.shape}|${t.faces.map((f) => `${f.p}:${f.c}:${f.a ?? ""}`).join("|")}`;
    let made = byType.get(key);
    if (made === undefined) byType.set(key, (made = make(t, source)));
    return made;
  };
}

/** a geometry of the vertices of some groups, one after another, with the source's bounds; the groups are for the caller to add */
export function copyGroups(source: THREE.BufferGeometry, groups: THREE.BufferGeometry["groups"]): THREE.BufferGeometry {
  const count = groups.reduce((n, g) => n + g.count, 0);
  const geometry = new THREE.BufferGeometry();
  for (const [name, from] of Object.entries(source.attributes)) {
    const data = new Float32Array(count * from.itemSize);
    let at = 0;
    for (const g of groups)
      for (let v = g.start; v < g.start + g.count; v++) for (let k = 0; k < from.itemSize; k++) data[at++] = from.getComponent(v, k);
    geometry.setAttribute(name, new THREE.BufferAttribute(data, from.itemSize));
  }
  geometry.boundingBox = source.boundingBox?.clone() ?? null;
  geometry.boundingSphere = source.boundingSphere?.clone() ?? null;
  return geometry;
}
