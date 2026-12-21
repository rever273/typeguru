import { describe, expect, it } from "vitest";
import { blockType, buildShapeError, COMMUNITY_BLUEPRINTS, COMMUNITY_HOME, communityBlueprint, communityBlocks, communityPlaced, communityVerdict, communityWant, placementError, type MapView } from "../src/index.js";

describe("community blueprints (D211)", () => {
  for (const bp of COMMUNITY_BLUEPRINTS) {
    const o = COMMUNITY_HOME[bp.id]!;

    it(`${bp.id}: made of ordinary blocks, at least 500, inside its area and on its island`, () => {
      expect(bp.blocks.length).toBeGreaterThanOrEqual(500);
      const seen = new Set<string>();
      const land = new Set(bp.island.map((l) => `${l.x},${l.z}`));
      for (const b of bp.blocks) {
        const t = blockType(b.type);
        expect(t, b.type).toBeDefined();
        // nothing a person has to unlock or earn: everybody can build every block of it
        expect(t!.unlock ?? t!.achievement ?? t!.letters, b.type).toBeUndefined();
        expect(buildShapeError(b.type, b.x + o.x, b.y, b.z + o.z, b.rot), `${b.type} ${b.x},${b.y},${b.z}`).toBeNull();
        expect(b.y).toBeGreaterThanOrEqual(1);
        expect(b.x).toBeGreaterThanOrEqual(bp.area.x0);
        expect(b.x).toBeLessThanOrEqual(bp.area.x1);
        expect(b.z).toBeGreaterThanOrEqual(bp.area.z0);
        expect(b.z).toBeLessThanOrEqual(bp.area.z1);
        expect(land.has(`${b.x},${b.z}`), `${b.x},${b.z} stands on the island`).toBe(true);
        const key = `${b.x},${b.y},${b.z}`;
        expect(seen.has(key)).toBe(false);
        seen.add(key);
      }
      for (const l of bp.island) {
        expect(blockType(l.type)?.terrain, l.type).toBe(true);
        expect(l.x).toBeGreaterThanOrEqual(bp.area.x0);
        expect(l.x).toBeLessThanOrEqual(bp.area.x1);
        expect(l.z).toBeGreaterThanOrEqual(bp.area.z0);
        expect(l.z).toBeLessThanOrEqual(bp.area.z1);
      }
    });

    it(`${bp.id}: nothing floats: every block has a block or land directly below it, with two explicit exceptions`, () => {
      const at = new Map(bp.blocks.map((k) => [`${k.x},${k.y},${k.z}`, k]));
      const land = new Set(bp.island.map((l) => `${l.x},${l.z}`));
      const below = (k: { x: number; y: number; z: number }): boolean => (k.y === 1 ? land.has(`${k.x},${k.z}`) : at.has(`${k.x},${k.y - 1},${k.z}`));
      // exception 1: stairs and ledge blocks of a spiral, and floor plates, are held by the wall at their own level: a chain of such blocks
      // at one level reaches a block that has a block below it
      const ATTACHED = new Set(["stairs_stone", "polished_stone", "parquet", "limestone", "travertine", "marble"]);
      const side = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
      const attached = (k: { x: number; y: number; z: number }): boolean => {
        const seen = new Set([`${k.x},${k.z}`]);
        const queue = [[k.x, k.z]] as Array<[number, number]>;
        for (let head = 0; head < queue.length; head++) {
          const [x, z] = queue[head]!;
          for (const [dx, dz] of side) {
            const n = at.get(`${x + dx},${k.y},${z + dz}`);
            if (!n) continue;
            if (below(n) && n.type !== "stairs_stone" && n.type !== "polished_stone" && n.type !== "parquet") return true;
            const key = `${n.x},${n.z}`;
            if (ATTACHED.has(n.type) && !seen.has(key)) {
              seen.add(key);
              queue.push([n.x, n.z]);
            }
          }
        }
        return false;
      };
      const floating = bp.blocks.filter((k) => !below(k) && !(ATTACHED.has(k.type) && attached(k)));
      expect(floating.map((k) => `${k.type} ${k.x},${k.y},${k.z}`).slice(0, 8)).toEqual([]);
      // furniture and the like never stand on nothing (no exception at all for them)
      for (const k of bp.blocks) if (!ATTACHED.has(k.type)) expect(below(k), `${k.type} ${k.x},${k.y},${k.z}`).toBe(true);
    });

    it(`${bp.id}: can be built in some order under the placement rules of the world`, () => {
      const placed = new Map<string, string>();
      for (const l of bp.island) placed.set(`${l.x + o.x},0,${l.z + o.z}`, l.type);
      const map: MapView = { land: placed.size, has: (x, y, z) => placed.has(`${x},${y},${z}`), typeAt: (x, y, z) => placed.get(`${x},${y},${z}`), rotAt: () => 0 };
      let todo = communityBlocks(bp, o).sort((a, b) => a.y - b.y);
      // a block that cannot go yet waits for the next round (the people building it choose the order)
      for (let round = 0; round < 80 && todo.length; round++) {
        const wait: typeof todo = [];
        for (const b of todo) {
          if (placementError(map, b.type, b.x, b.y, b.z, b.rot)) wait.push(b);
          else placed.set(`${b.x},${b.y},${b.z}`, b.type);
        }
        if (wait.length === todo.length) break;
        todo = wait;
      }
      expect(todo.map((b) => `${b.type} ${b.x},${b.y},${b.z}: ${placementError(map, b.type, b.x, b.y, b.z, b.rot)}`).slice(0, 5)).toEqual([]);
    });

    it(`${bp.id}: the verdict accepts exactly the blueprint's block in its cell and nothing else inside the area`, () => {
      const first = communityBlocks(bp, o)[0]!;
      expect(communityVerdict(bp, o, first.x, first.y, first.z, first.type, first.rot)).toBe("ok");
      expect(communityVerdict(bp, o, first.x, first.y, first.z, first.type === "limestone" ? "marble" : "limestone", first.rot)).toBe("wrong");
      // the turn is the blueprint's to set: the right block with another turn is accepted
      expect(communityVerdict(bp, o, first.x, first.y, first.z, first.type, (first.rot + 1) & 3)).toBe("ok");
      // a cell of the island that the blueprint leaves empty, and its land level
      const free = bp.island.find((l) => !bp.blocks.some((b) => b.x === l.x && b.z === l.z))!;
      expect(communityVerdict(bp, o, o.x + free.x, 1, o.z + free.z, "grass", 0)).toBe("wrong");
      expect(communityVerdict(bp, o, o.x + bp.island[0]!.x, 0, o.z + bp.island[0]!.z, "grass", 0)).toBe("wrong");
      // the sea round the island is free to build on, like the land beside a monument's zone
      expect(communityVerdict(bp, o, o.x + bp.area.x1 + 1, 1, o.z, "limestone", 0)).toBe("outside");
      expect(communityVerdict(bp, o, o.x, 1, o.z + bp.area.z0 - 1, "limestone", 0)).toBe("outside");
      expect(communityWant(bp, o, first.x, first.y, first.z)).toMatchObject({ type: first.type, rot: first.rot });
    });

    it(`${bp.id}: progress counts the blocks that stand as the blueprint wants them`, () => {
      const blocks = communityBlocks(bp, o);
      const world = new Map(blocks.map((b) => [`${b.x},${b.y},${b.z}`, { type: b.type, rot: b.rot }]));
      const at = (x: number, y: number, z: number) => world.get(`${x},${y},${z}`);
      expect(communityPlaced(bp, o, at)).toBe(blocks.length);
      world.delete(`${blocks[0]!.x},${blocks[0]!.y},${blocks[0]!.z}`);
      world.set(`${blocks[1]!.x},${blocks[1]!.y},${blocks[1]!.z}`, { type: "grass", rot: 0 });
      expect(communityPlaced(bp, o, at)).toBe(blocks.length - 2);
    });
  }

  it("is a registry: ids are unique and every blueprint has its first place", () => {
    expect(new Set(COMMUNITY_BLUEPRINTS.map((b) => b.id)).size).toBe(COMMUNITY_BLUEPRINTS.length);
    for (const bp of COMMUNITY_BLUEPRINTS) expect(COMMUNITY_HOME[bp.id]).toBeDefined();
    expect(communityBlueprint("lighthouse")?.id).toBe("lighthouse");
    expect(communityBlueprint("nothing")).toBeUndefined();
  });
});
