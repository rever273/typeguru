import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { BlockMap } from "../src/world/scene/blockMap";
import { pickBlock } from "../src/world/scene/pickBlock";

describe("TypeWorld: picking a piece that rests on a floor tile (D162)", () => {
  // a ray coming down at a slant into the tile's cell, above the tile: there the piece is drawn, not in the cell above only
  const ray = new THREE.Ray(new THREE.Vector3(0, 3.2, -2.5), new THREE.Vector3(0, -0.8, 1).normalize());
  const tile = { id: 1, x: 0, y: 1, z: 0, type: "asphalt", rot: 0 };
  const hit = (...blocks: Array<typeof tile>) => {
    const map = new BlockMap();
    for (const b of blocks) map.put(b);
    return pickBlock(ray, map, null);
  };

  it("picks the piece, and the tile once nothing stands on it", () => {
    const piece = { ...tile, id: 2, y: 2, type: "bicycle" };
    expect(hit(tile, piece)).toMatchObject({ kind: "block", block: { id: 2 } });
    expect(hit(tile)).toMatchObject({ kind: "block", block: { id: 1 }, normal: [0, 1, 0] });
  });
});
