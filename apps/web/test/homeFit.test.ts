import { describe, expect, it } from "vitest";
import { defaultRecipe, planHome, type HomeRecipe } from "@typeguru/core";
import { IDEAS } from "../src/world/ideas";
import { centreOf, evaluateFit, homeTry, ideaTry, type FitWorld } from "../src/world/homeFit";

/** a synthetic world: a rectangle of ground, some blocks, some reserved columns; chunks are known inside `known` */
function world(opts: { ground?: (x: number, z: number) => boolean; blocks?: Record<string, { type: string; mine: boolean }>; reserved?: (x: number, z: number) => boolean; known?: (x: number, z: number) => boolean } = {}): FitWorld {
  return {
    at: (x, y, z) => opts.blocks?.[`${x},${y},${z}`],
    ground: opts.ground ?? (() => true),
    reserved: opts.reserved ?? (() => false),
    known: opts.known ?? (() => true),
  };
}
const recipe = (patch: Partial<HomeRecipe> = {}): HomeRecipe => ({ ...defaultRecipe("cottage"), ...patch });
const at = { x: 40, z: 40 };

describe("TG_013 stage 3: trying a design on the map", () => {
  it("fits on free ground: green, nothing to buy but the blocks", () => {
    const plan = homeTry(recipe());
    const r = evaluateFit(plan, at, world(), 100000);
    expect(r.tone).toBe("ok");
    expect(r.missingLand).toBe(0);
    expect(r.cost.land).toBe(0);
    expect(r.blocks.left).toBe(r.blocks.total);
    expect(r.missingCharacters).toBe(0);
    expect(r.tree).toBe("ready");
    expect(r.ghost.length).toBe(plan.elements.length);
  });

  it("counts missing land separately and never adds it for the person", () => {
    const plan = homeTry(recipe());
    const [cx, cz] = centreOf(plan);
    // water everywhere except the column x < 40 (the shore is to the west)
    const r = evaluateFit(plan, at, world({ ground: (x) => x < at.x - cx + 2 }), 0);
    expect(r.tone).toBe("warn");
    expect(r.missingLand).toBeGreaterThan(0);
    expect(r.cost.land).toBe(r.missingLand * 10);
    expect(r.detached).toBe(0);
    expect(r.missingCharacters).toBe(r.cost.total);
    void cz;
  });

  it("an isolated ocean spot needs a connection of unknown cost, never a promise of an island", () => {
    const plan = homeTry(recipe());
    const r = evaluateFit(plan, at, world({ ground: () => false }), 100000);
    expect(r.tone).toBe("warn");
    expect(r.detached).toBe(1);
    expect(r.missingLand).toBe(plan.land.length);
  });

  it("a yard may include water without turning red", () => {
    const plan = homeTry(recipe());
    const yard = new Set(plan.yard.map(([x, z]) => `${x},${z}`));
    const [cx, cz] = centreOf(plan);
    const r = evaluateFit(plan, at, world({ ground: (x, z) => !yard.has(`${x - at.x + cx},${z - at.z + cz}`) }), 0);
    expect(r.tone).toBe("ok");
    expect(r.missingYard).toBe(plan.yard.length);
  });

  it("names the obstruction: a road, a foreign block, a monument, a structure in the yard", () => {
    const plan = homeTry(recipe());
    const [cx, cz] = centreOf(plan);
    const first = plan.elements.find((e) => e.required)!;
    const wx = first.x - cx + at.x;
    const wz = first.z - cz + at.z;
    const road = evaluateFit(plan, at, world({ blocks: { [`${wx},${first.y},${wz}`]: { type: "asphalt", mine: true } } }), 0);
    expect(road.tone).toBe("bad");
    expect(road.obstructions[0]).toMatchObject({ kind: "occupied", type: "asphalt", x: wx, y: first.y, z: wz });
    const foreign = evaluateFit(plan, at, world({ blocks: { [`${wx},${first.y},${wz}`]: { type: "plaster_white", mine: false } } }), 0);
    expect(foreign.obstructions[0]?.kind).toBe("foreign");
    const monument = evaluateFit(plan, at, world({ reserved: (x, z) => x === wx && z === wz }), 0);
    expect(monument.tone).toBe("bad");
    expect(monument.obstructions[0]?.kind).toBe("monument");
    const [yx, yz] = plan.yard[0]!;
    const yardBlock = evaluateFit(plan, at, world({ blocks: { [`${yx - cx + at.x},5,${yz - cz + at.z}`]: { type: "bush", mine: false } } }), 0);
    expect(yardBlock.tone).toBe("bad");
    expect(yardBlock.obstructions[0]?.kind).toBe("yard");
  });

  it("does not charge twice for a compatible piece of their own already in place, but a foreign one is never appropriated", () => {
    const plan = homeTry(recipe());
    const [cx, cz] = centreOf(plan);
    const wall = plan.elements.find((e) => e.role === "wall")!;
    const key = `${wall.x - cx + at.x},${wall.y},${wall.z - cz + at.z}`;
    const base = evaluateFit(plan, at, world(), 0);
    const mine = evaluateFit(plan, at, world({ blocks: { [key]: { type: "plaster_cream", mine: true } } }), 0);
    expect(mine.tone).toBe("ok");
    expect(mine.blocks.have).toBe(1);
    expect(mine.cost.structure).toBe(base.cost.structure - 15);
    // a window where a wall is planned does not satisfy it
    const wrong = evaluateFit(plan, at, world({ blocks: { [key]: { type: "window_white", mine: true } } }), 0);
    expect(wrong.tone).toBe("bad");
  });

  it("an area that is not loaded is unknown, never green", () => {
    const r = evaluateFit(homeTry(recipe()), at, world({ known: () => false }), 0);
    expect(r.tone).toBe("unknown");
    expect(r.unknownColumns).toBeGreaterThan(0);
  });

  it("an ordinary idea is tried at every turn without a yard, a tree or a claim", () => {
    for (const idea of IDEAS)
      for (let rot = 0; rot < 4; rot++) {
        const plan = ideaTry(idea, rot);
        expect(plan.yard).toEqual([]);
        expect(plan.elements.length).toBe(idea.blocks.length);
        expect(Math.min(...plan.elements.map((e) => e.x))).toBe(0);
        const r = evaluateFit(plan, at, world(), 0);
        expect(r.tone).toBe("ok");
        expect(r.tree).toBe("none");
      }
    expect(ideaTry(IDEAS[0]!, 0).size).toEqual(expect.objectContaining({ height: expect.any(Number) }));
  });

  it("turning four times returns to the same home", () => {
    const base = planHome(recipe());
    const turned = planHome(recipe({ rot: 0 }));
    expect(turned).toEqual(base);
    const four = [0, 1, 2, 3].map((rot) => planHome(recipe({ rot: rot as 0 | 1 | 2 | 3 })).elements.length);
    expect(new Set(four).size).toBe(1);
  });
});
