import { describe, expect, it } from "vitest";
import { Ray, Vector3 } from "three";
import { blockType } from "@typeguru/core";
import { BlockLooks } from "../src/world/scene/blockLooks";
import { BlockMap } from "../src/world/scene/blockMap";
import { LetterDrops } from "../src/world/letterDrops";
import { Cutaway } from "../src/world/scene/cutaway";
import { NameBoards } from "../src/world/scene/nameBoards";
import { PENDING_BASE } from "../src/world/sync";
import { ViewCamera } from "../src/world/scene/viewCamera";

describe("looks after a cutaway (D26)", () => {
  it("are those of a freshly drawn map once the cut is off", () => {
    const map = new BlockMap();
    let id = 0;
    for (let x = 0; x < 3; x++)
      for (let y = 1; y <= 4; y++) for (let z = 0; z < 3; z++) map.put({ id: ++id, x, y, z, type: x === 1 && y === 4 ? "oak_planks" : "red_brick", rot: 0 });
    const cut = new Cutaway();
    const looks = new BlockLooks(map, cut);
    const all = () => [...map.cells.values()].map((b) => looks.of(b, blockType(b.type)!));
    const fresh = all();
    const move = (to: number | null) => {
      looks.cutMoves(cut.y, to);
      cut.set(to);
    };
    // drawn while cut (a look dropped by an edit or not read yet is worked out under the cut), at two heights, then the whole world again
    move(2);
    all();
    move(1);
    all();
    move(null);
    expect(all()).toEqual(fresh);
  });
});

describe("the camera's distance (D24)", () => {
  it("is kept after a change that moved the camera and its target unevenly", () => {
    const canvas = { style: {}, addEventListener() {}, removeEventListener() {}, getRootNode: () => ({ addEventListener() {}, removeEventListener() {} }), ownerDocument: { addEventListener() {}, removeEventListener() {} } };
    const view = new ViewCamera(canvas as unknown as HTMLCanvasElement);
    view.set({ x: 5, z: 5 });
    const distance = () => view.camera.position.distanceTo(view.controls.target);
    const full = distance();
    view.camera.position.lerp(view.controls.target, 0.8);
    view.controls.dispatchEvent({ type: "change" });
    expect(distance()).toBeCloseTo(full, 3);
    expect(view.current.x).toBeCloseTo(5, 6);
  });
});

describe("a click on a wall (engine.ts)", () => {
  it("does not pick up the letter behind it", () => {
    // (its constructor draws a texture: only the picking is used here)
    const drops = Object.create(LetterDrops.prototype) as LetterDrops;
    (drops as unknown as { shown: object[] }).shown = [{ id: 7, own: true, leaving: -1, x: 0, y: 1, z: 0 }];
    const ray = new Ray(new Vector3(0, 1.45, 10), new Vector3(0, 0, -1));
    expect(drops.pick(ray, 8)).toBeNull();
    expect(drops.pick(ray, 12)).toBe(7);
  });
});

describe("a name board just built (D23)", () => {
  it("is not asked about while its id is the page's own temporary one", () => {
    const boards = new NameBoards(new BlockMap());
    const board = { x: 0, y: 2, z: 0, type: "name_board", rot: 0 };
    boards.edit({ ...board, id: 7 }, true);
    boards.edit({ ...board, x: 1, id: PENDING_BASE + 1 }, true);
    expect(boards.ids()).toEqual([7]);
  });
});
