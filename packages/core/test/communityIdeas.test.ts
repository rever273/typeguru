import { describe, expect, it } from "vitest";
import { blockType, buildShapeError, COMMUNITY_BLUEPRINTS, COMMUNITY_HOME, communityArea, communityBlueprint, communityIslandRuns, communityBlocks, communityBuilding, communityPlaced, communityRot, communityWant, isFlat, placementError, restsOnFloor, sharedRule, type MapView } from "../src/index.js";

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

    // D215: the lighthouse was drawn with this stricter rule; the later buildings have balconies and overhangs (the layer test holds them)
    if (bp.id === "lighthouse") it(`${bp.id}: nothing floats: every block has a block or land directly below it, with two explicit exceptions`, () => {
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

    it(`${bp.id}: furniture stands on something: a floor tile (it rests on its top) or a block without a gap`, () => {
      const at = new Map([...bp.island.map((l) => [`${l.x},0,${l.z}`, l.type] as const), ...bp.blocks.map((b) => [`${b.x},${b.y},${b.z}`, b.type] as const)]);
      for (const b of bp.blocks) {
        if (!blockType(b.type)!.onFloor) continue;
        const under = at.get(`${b.x},${b.y - 1},${b.z}`);
        expect(under && (!isFlat(under) || restsOnFloor(b.type, under)), `${b.type} at ${b.x},${b.y},${b.z} on ${under}`).toBe(true);
      }
    });

    it(`${bp.id}: can be built layer by layer under the placement rules of the world`, () => {
      const placed = new Map<string, { type: string; rot: number }>();
      for (const l of bp.island) placed.set(`${l.x + o.x},0,${l.z + o.z}`, { type: l.type, rot: 0 });
      const map: MapView = { land: placed.size, has: (x, y, z) => placed.has(`${x},${y},${z}`), typeAt: (x, y, z) => placed.get(`${x},${y},${z}`)?.type, rotAt: (x, y, z) => placed.get(`${x},${y},${z}`)?.rot ?? 0 };
      const all = communityBlocks(bp, o);
      const unbuilt: string[] = [];
      for (const level of [...new Set(all.map((b) => b.y))].sort((a, b) => a - b)) {
        let todo = all.filter((b) => b.y === level);
        // within a layer the people choose the order: a block that cannot go yet waits for its neighbour
        while (todo.length) {
          const wait: typeof todo = [];
          for (const b of todo) {
            if (placementError(map, b.type, b.x, b.y, b.z, b.rot)) wait.push(b);
            else placed.set(`${b.x},${b.y},${b.z}`, { type: b.type, rot: b.rot });
          }
          if (wait.length === todo.length) break;
          todo = wait;
        }
        for (const b of todo) unbuilt.push(`${b.type} ${b.x},${b.y},${b.z}: ${placementError(map, b.type, b.x, b.y, b.z, b.rot)}`);
      }
      expect(unbuilt.slice(0, 5)).toEqual([]);
    });

    it(`${bp.id}: the verdict accepts exactly the blueprint's block in its cell and nothing else inside the area`, () => {
      const first = communityBlocks(bp, o)[0]!;
      const why = (x: number, y: number, z: number, type: string) => sharedRule([communityBuilding(bp.id, o, "active")!], { kind: "build", x, y, z, type })?.code ?? "ok";
      expect(why(first.x, first.y, first.z, first.type)).toBe("ok");
      expect(why(first.x, first.y, first.z, first.type === "limestone" ? "marble" : "limestone")).toBe("COMMUNITY_BLUEPRINT");
      // the turn is the blueprint's to set
      expect(communityRot([{ blueprint: bp, origin: o }], first.x, first.y, first.z, first.type)).toBe(first.rot);
      expect(communityRot([{ blueprint: bp, origin: o }], first.x, first.y, first.z, "red_brick")).toBeNull();
      // a cell of the island that the blueprint leaves empty, and its land level
      const free = bp.island.find((l) => !bp.blocks.some((b) => b.x === l.x && b.z === l.z))!;
      expect(why(o.x + free.x, 1, o.z + free.z, "grass")).toBe("COMMUNITY_BLUEPRINT");
      expect(why(o.x + bp.island[0]!.x, 0, o.z + bp.island[0]!.z, "grass")).toBe("COMMUNITY_BLUEPRINT");
      // land may be added in the sea round the island, everywhere
      for (let x = bp.area.x0 - 1; x <= bp.area.x1 + 1; x++) expect(why(o.x + x, 0, o.z + bp.area.z0 - 1, "grass")).toBe("ok");
      expect(why(o.x + bp.area.x1 + 3, 1, o.z, "limestone")).toBe("ok");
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

  it("has the island runs the Worker serves equal to the islands (npm run community:land), and no two places overlap", () => {
    const boxes = COMMUNITY_BLUEPRINTS.map((bp) => communityArea(bp, COMMUNITY_HOME[bp.id]!));
    for (const [i, a] of boxes.entries()) for (const b of boxes.slice(i + 1)) expect(a.x0 > b.x1 || b.x0 > a.x1 || a.z0 > b.z1 || b.z0 > a.z1).toBe(true);
    for (const bp of COMMUNITY_BLUEPRINTS) {
      const cells = communityIslandRuns(bp.id, { x: 0, z: 0 }).flatMap(([z, x0, x1]) => Array.from({ length: x1 - x0 + 1 }, (_, i) => `${x0 + i},${z}`));
      expect(bp.total).toBe(bp.blocks.length);
      expect(cells.sort()).toEqual(bp.island.map((l) => `${l.x},${l.z}`).sort());
    }
  });

  it("D240: the outer stair of the unfinished tower starts on the ground and goes up step by step", () => {
    const tower = communityBlueprint("sail_tower")!;
    for (let k = 0; k < 6; k++) expect(tower.blocks.find((b) => b.x === -8 && b.y === 1 + k && b.z === 4 - k)).toMatchObject({ type: "stairs_stone", rot: 0 });
  });

  it("is a registry: ids are unique and every blueprint has its first place", () => {
    expect(new Set(COMMUNITY_BLUEPRINTS.map((b) => b.id)).size).toBe(COMMUNITY_BLUEPRINTS.length);
    for (const bp of COMMUNITY_BLUEPRINTS) expect(COMMUNITY_HOME[bp.id]).toBeDefined();
    expect(communityBlueprint("lighthouse")?.id).toBe("lighthouse");
    expect(communityBlueprint("nothing")).toBeUndefined();
  });
});
