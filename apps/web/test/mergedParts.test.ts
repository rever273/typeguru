import { describe, expect, it } from "vitest";
import { Matrix4, Quaternion, Vector3 } from "three";
import { BLOCK_TYPES, blockType } from "@typeguru/core";
import { mergedMesh, showMerged, writeOut, type Pose, type Template } from "../src/world/mergedParts";
import { farGeometry, plainCubeGeometry, shapeGeometry, underside } from "../src/world/shapes";
import { MERGED_MOTIONS, MERGED_TINT, mergedVertex } from "../src/world/sky";

const triangle = (mark: number): Template => ({
  count: 3,
  position: Float32Array.from([0.5, 0, 0, 0, 1, 0, 0, 0, 0.25]),
  normal: Float32Array.from([0, 1, 0, 1, 0, 0, 0, 0.6, 0.8]),
  uv: Float32Array.from([0, 0, 1, 0, 0, 1]),
  layer: Uint16Array.from([mark, 0, mark, 0, mark, 1]),
  look: Uint8Array.from([1, 0, 1, 0, 1, 255]),
  rest: null,
});
const pose = (over: Partial<Pose> = {}): Pose => ({ x: 0, y: 0, z: 0, turn: 0, sx: 1, sy: 1, sz: 1, tint: 1, ...over });

describe("TypeWorld joined meshes of a region", () => {
  it("writes a block out exactly where its instance would stand, with its normals", () => {
    const t = triangle(7);
    const p = pose({ x: -40, y: 3, z: 12, turn: 2.1, sx: 0.9, sy: 1.2, sz: 0.9, tint: 0.73 });
    const { data } = writeOut(t, [pose(), p]);
    const m = new Matrix4().compose(new Vector3(p.x, p.y, p.z), new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), p.turn), new Vector3(p.sx, p.sy, p.sz));
    const turned = m.clone().invert().transpose();
    for (let v = 0; v < 3; v++) {
      const want = new Vector3().fromArray(t.position, v * 3).applyMatrix4(m);
      const normal = new Vector3().fromArray(t.normal, v * 3).transformDirection(turned);
      const at = 3 + v;
      expect(new Vector3().fromArray(data.position, at * 3).distanceTo(want)).toBeLessThan(1e-4);
      expect(new Vector3().fromArray(data.normal, at * 4).divideScalar(127).distanceTo(normal)).toBeLessThan(0.01);
      expect([...data.place.slice(at * 4, at * 4 + 3)]).toEqual([p.x, p.y, p.z]);
      expect(data.place[at * 4 + 3]).toBeCloseTo(p.turn, 5);
      expect((data.look[at * 4]! / 255) * MERGED_TINT).toBeCloseTo(p.tint, 2);
    }
    expect([...data.layerOf.slice(6, 12)]).toEqual([7, 0, 7, 0, 7, 1]);
  });

  it("near draws the full forms and what is always drawn, far the light forms and what is always drawn", () => {
    const written = (mark: number) => writeOut(triangle(mark), [pose({ x: mark })]);
    const pieces = [
      { always: written(1), near: null, far: null },
      { always: null, near: written(2), far: written(3) },
      { always: written(4), near: null, far: null },
      { always: null, near: written(5), far: written(6) },
    ];
    const check = () => {
      const mesh = mergedMesh(pieces);
      const shown = (far: boolean) => {
        showMerged(mesh, far);
        const { start, count } = mesh.geometry.drawRange;
        const layers = mesh.geometry.getAttribute("layerOf");
        return [...new Set(Array.from({ length: count }, (_, i) => layers.getX(start + i)))].sort();
      };
      expect(shown(false)).toEqual([1, 2, 4, 5]);
      expect(shown(true)).toEqual([1, 3, 4, 6]);
      expect(mesh.geometry.boundingSphere!.containsPoint(new Vector3(1.5, 0, 0))).toBe(true);
      expect(mesh.geometry.boundingSphere!.containsPoint(new Vector3(6.5, 0, 0))).toBe(true);
    };
    check();
    // joined again after an edit: the pieces, now views of the first joined buffer, are the same
    pieces.splice(0, 1);
    pieces.push({ always: written(1), near: null, far: null });
    check();
  });

  it("moves every motion a joined mesh may carry, in the shape's own coordinates", () => {
    const code = mergedVertex();
    MERGED_MOTIONS.forEach((motion, i) => expect(code, motion).toContain(`kind == ${i + 1})`));
    // the attribute is in the world's coordinates and the varying belongs to the materials of single surfaces
    expect(code.match(/\bposition\b/g)).toHaveLength(1);
    expect(code).not.toContain("vMotionGlow");
  });
});

describe("TypeWorld light forms", () => {
  const triangles = (g: { getAttribute(name: string): { count: number } }) => g.getAttribute("position").count / 3;

  it("the heavy pieces have one of the same size and surfaces with far fewer triangles", () => {
    for (const [id, most] of [["canvas", 24], ["flowers_red", 140], ["column_white", 64]] as const) {
      const t = blockType(id)!;
      const full = shapeGeometry(t);
      const light = farGeometry(t)!;
      expect(triangles(light), id).toBeLessThanOrEqual(most);
      const slots = new Set(full.groups.map((g) => g.materialIndex));
      for (const g of light.groups) expect(slots.has(g.materialIndex), id).toBe(true);
      for (const axis of ["x", "y", "z"] as const) {
        expect(light.boundingBox!.max[axis], id).toBeCloseTo(full.boundingBox!.max[axis], 1);
        if (axis !== "y") expect(light.boundingBox!.min[axis], id).toBeCloseTo(full.boundingBox!.min[axis], 1);
      }
    }
    expect(farGeometry(blockType("bench")!)).toBeNull();
  });

  it("no block type hides a very heavy shape that is laid by the hundred", () => {
    // building materials and ground: the kinds a monument is made of
    const heavy = BLOCK_TYPES.filter((t) => ["cube", "slab", "stairs", "column", "arch", "battlement", "roof", "floor"].includes(t.shape) && triangles(farGeometry(t) ?? shapeGeometry(t)) > 100);
    expect(heavy.map((t) => t.id)).toEqual([]);
  });

  it("a region's cubes are drawn without their undersides, and nothing else is missing", () => {
    const cube = plainCubeGeometry();
    expect(triangles(cube)).toBe(10);
    const normal = cube.getAttribute("normal");
    const sides = new Set(Array.from({ length: normal.count }, (_, v) => [normal.getX(v), normal.getY(v), normal.getZ(v)].map(Math.round).join()));
    expect(sides.size).toBe(5);
    expect(underside(-1)).toBe(true);
    // a face tilted enough for the low camera to see
    expect(underside(-0.9)).toBe(false);
  });
});
