import { describe, expect, it } from "vitest";
import { defaultRecipe, planHome, compatibleTypes } from "@typeguru/core";
import { IDEAS } from "../src/world/ideas";
import { ideaTry, homeTry, centreOf, evaluateFit, standLevel, type FitWorld } from "../src/world/homeFit";
import { applyPalette, guideView, paletteChoices } from "../src/world/guide";

type Cells = Record<string, { type: string; mine: boolean }>;
const world = (cells: Cells, ground: (x: number, z: number) => boolean = () => true): FitWorld => ({
  at: (x, y, z) => cells[`${x},${y},${z}`],
  ground,
  reserved: () => false,
  known: () => true,
});
const at = { x: 40, z: 40 };
const lighthouse = () => ideaTry(IDEAS.find((i) => i.id === "lighthouse")!, 0);
/** the plan's required elements standing as the person's own blocks */
const stand = (plan: ReturnType<typeof lighthouse>, anchor: { x: number; z: number }, upTo = Infinity): Cells => {
  const [cx, cz] = centreOf(plan);
  const cells: Cells = {};
  for (const e of plan.elements) if (e.required && e.y <= upTo) cells[`${e.x + anchor.x - cx},${e.y},${e.z + anchor.z - cz}`] = { type: e.type, mine: true };
  return cells;
};

describe("TG_013 stage 5: the building guide", () => {
  it("an empty site: land first, then the lowest layer; phases and picture follow the mode", () => {
    const plan = lighthouse();
    const empty = guideView(plan, at, world({}), 0, "missing", null);
    expect(empty.phases.structure.done).toBe(0);
    expect(empty.phases.land.total).toBe(plan.land.length);
    expect(empty.next.kind).toBe("block");
    if (empty.next.kind === "block") expect(empty.next.y).toBe(1);
    expect(empty.ghost.length).toBe(empty.report.ghost.filter((g) => g.required).length);
    expect(guideView(plan, at, world({}), 0, "hidden", null).ghost).toEqual([]);
    const layer = guideView(plan, at, world({}), 0, "layer", 3);
    expect(layer.ghost.every((g) => g.y === 3)).toBe(true);
    expect(layer.layer).toBe(3);
    // a layer with nothing left falls back to the lowest layer that still has something
    expect(guideView(plan, at, world({}), 0, "layer", 999).layer).toBe(empty.layers[0]);
  });

  it("in layer mode the next step (and so the material) follows the layer shown", () => {
    const plan = lighthouse();
    const empty = guideView(plan, at, world({}), 0, "missing", null);
    // every layer below the chosen one stands, so its pieces can be placed
    for (const chosen of empty.layers.slice(1, 8)) {
      const view = guideView(plan, at, world(stand(plan, at, chosen - 1)), 0, "layer", chosen);
      expect(view.layer).toBe(chosen);
      expect(view.next).toMatchObject({ kind: "block", y: chosen });
    }
    // the same world seen as a whole still points at the lowest missing piece
    const below = stand(plan, at, empty.layers[2]! - 1);
    expect(guideView(plan, at, world(below), 0, "missing", null).next).toMatchObject({ y: empty.layers[2] });
    // a layer chosen above unbuilt ones says what is missing there, at its own height, not a piece of the lowest layer
    const high = guideView(plan, at, world({}), 0, "layer", empty.layers[4]!);
    expect(high.next).toMatchObject({ y: empty.layers[4] });
  });

  it.each(["flowerCross", "gardenSeat"])("requires and counts every piece of %s", (id) => {
    const idea = IDEAS.find(i => i.id === id)!;
    const plan = ideaTry(idea, 0);
    const empty = guideView(plan, at, world({}), 0, "missing", null);
    expect(empty.phases.structure).toEqual({ done: 0, total: idea.blocks.length });
    expect(empty.next.kind).toBe("block");
    const cells = stand(plan, at);
    const flower = Object.keys(cells).find(key => cells[key]!.type.startsWith("flowers_"))!;
    const complete = guideView(plan, at, world(cells), 0, "missing", null);
    expect(complete.next.kind).toBe("done");
    delete cells[flower];
    const partial = guideView(plan, at, world(cells), 0, "missing", null);
    expect(partial.phases.structure.done).toBe(idea.blocks.length - 1);
    expect(partial.next).toMatchObject({ kind: "block", type: expect.stringMatching(/^flowers_/) });
  });

  it("checks wall decorations separately when they share a cell", () => {
    const plan = ideaTry({ id: "twoLanterns", effort: "simple", blocks: [
      { x: 1, y: 1, z: 1, rot: 0, type: "wall_lantern" },
      { x: 1, y: 1, z: 1, rot: 2, type: "wall_lantern" },
    ] }, 0);
    const map: FitWorld = {
      ...world({}),
      at: (x, y, z, rot) => x === at.x && y === 1 && z === at.z
        ? (rot === 2 ? undefined : { type: "wall_lantern", mine: true })
        : x === at.x && y === 1 && Math.abs(z - at.z) === 1 ? { type: "red_brick", mine: true } : undefined,
      decorRots: (x, y, z) => x === at.x && y === 1 && z === at.z ? [0] : [],
    };
    const view = guideView(plan, at, map, 100, "missing", null);
    expect(view.phases.structure).toEqual({ done: 1, total: 2 });
    expect(view.next).toMatchObject({ kind: "block", type: "wall_lantern", rot: 2 });
  });

  it("missing ground: the guide points at land that touches ground, and says when nothing does", () => {
    const plan = lighthouse();
    const [cx] = centreOf(plan);
    const shore = guideView(plan, at, world({}, (x) => x < at.x - cx + 1), 0, "missing", null);
    expect(shore.phases.land.done).toBeLessThan(shore.phases.land.total);
    expect(shore.next.kind).toBe("land");
    const sea = guideView(plan, at, world({}, () => false), 0, "missing", null);
    expect(sea.next.kind).toBe("reach");
  });

  it("only confirmed standing blocks count; an undo or a rollback takes the progress back", () => {
    const plan = lighthouse();
    const half = stand(plan, at, 4);
    const some = guideView(plan, at, world(half), 0, "missing", null);
    expect(some.phases.structure.done).toBeGreaterThan(0);
    expect(some.phases.structure.done).toBeLessThan(some.phases.structure.total);
    const all = guideView(plan, at, world(stand(plan, at)), 0, "missing", null);
    expect(all.phases.structure.done).toBe(all.phases.structure.total);
    expect(all.next.kind).toBe("done");
    // the last block is undone: the guide is back to one thing to place
    const key = Object.keys(stand(plan, at)).pop()!;
    const undone = { ...stand(plan, at) };
    delete undone[key];
    const back = guideView(plan, at, world(undone), 0, "missing", null);
    expect(back.phases.structure.done).toBe(all.phases.structure.total - 1);
    expect(back.next.kind).toBe("block");
  });

  it("a block of the wrong kind or somebody else's leaves the piece unmet and says why, and nothing is replaced", () => {
    const plan = lighthouse();
    const cells = stand(plan, at);
    const key = Object.keys(cells)[0]!;
    cells[key] = { type: "water", mine: true };
    const wrong = guideView(plan, at, world(cells), 0, "missing", null);
    expect(wrong.phases.structure.done).toBe(wrong.phases.structure.total - 1);
    expect(wrong.report.obstructions.length).toBeGreaterThan(0);
    // every placed block the plan does not accept is listed (to be framed in red), whatever the block is: any fitting material is fine
    expect(wrong.report.wrong).toHaveLength(1);
    expect(wrong.report.wrong[0]).toMatchObject({ type: "water" });
    expect(guideView(plan, at, world(stand(plan, at)), 0, "missing", null).report.wrong).toEqual([]);
    cells[key] = { type: cells[key]!.type, mine: false };
    const foreign = guideView(plan, at, world(cells), 0, "missing", null);
    expect(foreign.phases.structure.done).toBe(foreign.phases.structure.total - 1);
  });

  it("a different palette keeps the shape and claims no land; an incompatible swap is ignored", () => {
    const plan = lighthouse();
    expect(plan.yard).toEqual([]);
    const choice = paletteChoices(plan).find((c) => c.options.length > 1)!;
    expect(choice).toBeTruthy();
    const to = choice.options.find((o) => o !== choice.type)!;
    const swapped = applyPalette(plan, { [choice.type]: to });
    expect(swapped.elements.map((e) => [e.x, e.y, e.z, e.rot])).toEqual(plan.elements.map((e) => [e.x, e.y, e.z, e.rot]));
    expect(swapped.land).toEqual(plan.land);
    expect(swapped.elements.some((e) => e.type === to)).toBe(true);
    expect(applyPalette(plan, { [choice.type]: "water" })).toBe(plan);
    // the choices come from the plan without the palette: the swapped material keeps its row, and a second swap or a swap back applies at once
    expect(paletteChoices(plan).map((c) => c.type)).toContain(choice.type);
    const third = choice.options.find((o) => o !== choice.type && o !== to);
    if (third) expect(applyPalette(plan, { [choice.type]: third }).elements.some((e) => e.type === third)).toBe(true);
    expect(applyPalette(plan, {})).toBe(plan);
    // a block of the original material still counts for the swapped plan
    const standing = guideView(swapped, at, world(stand(plan, at)), 0, "missing", null);
    expect(standing.phases.structure.done).toBe(standing.phases.structure.total);
    for (const o of compatibleTypes(plan.elements.find((e) => e.type === choice.type)!)) expect(typeof o).toBe("string");
  });

  it("a home guide separates land, structure and the tree; the cost is shown after the balance", () => {
    const recipe = defaultRecipe("cottage");
    const plan = homeTry(recipe);
    expect(planHome(recipe).treeCells.length).toBeGreaterThan(0);
    const done = guideView(plan, at, world(stand(plan as never, at)), 0, "missing", null);
    expect(done.phases.planting).toEqual({ done: 0, total: 1 });
    expect(done.next.kind).toBe("tree");
    const rich = guideView(plan, at, world({}), 1_000_000, "missing", null);
    expect(rich.report.missingCharacters).toBe(0);
    const poor = guideView(plan, at, world({}), 0, "missing", null);
    expect(poor.report.missingCharacters).toBe(poor.report.cost.total);
  });

  it("an unloaded map is not 'done'", () => {
    const plan = lighthouse();
    const dark: FitWorld = { ...world({}), known: () => false };
    const v = guideView(plan, at, dark, 0, "missing", null);
    expect(v.next.kind).not.toBe("done");
    expect(v.phases.structure.done).toBe(0);
  });
});

it("guides a roof across a gap using side contact and distinguishes missing support from unloaded cells", () => {
  const plan = { ...lighthouse(), land: [[0, 0] as [number, number]], optionalLand: [],
    elements: [{ x: 0, y: 3, z: 0, type: "red_brick", rot: 0, role: "wall" as const, required: true }] };
  const next = (w: FitWorld) => guideView(plan, at, w, 0, "missing", null).next;
  expect(next(world({}))).toMatchObject({ kind: "blocked", type: "red_brick", reason: "NO_SUPPORT", y: 3 });
  expect(next(world({ "41,3,40": { type: "red_brick", mine: true } }))).toMatchObject({ kind: "block", x: 40, y: 3, z: 40 });
  expect(next({ ...world({}), known: () => false }).kind).toBe("loading");

});

it("a wrong block is the next step even when other things in the way are listed before it", () => {
  const cells: Cells = {};
  const elements = [0, 1, 2, 3].map((x) => ({ x, y: 1, z: 0, type: "red_brick", rot: 0, role: "wall" as const, required: true }));
  const plan = { ...lighthouse(), land: elements.map((e) => [e.x, e.z] as [number, number]), optionalLand: [], elements };
  const [cx] = centreOf(plan);
  // three columns with a block of the plan standing but the ground of the platform gone, the fourth holds a wrong block
  for (const x of [0, 1, 2]) cells[`${at.x + x - cx},2,${at.z}`] = { type: "red_brick", mine: true };
  cells[`${at.x + 3 - cx},1,${at.z}`] = { type: "grass", mine: false };
  cells[`${at.x + 3 - cx},2,${at.z}`] = { type: "water", mine: true };
  const view = guideView(plan, { ...at, y: 1 }, world(cells), 0, "missing", null);
  expect(view.next).toMatchObject({ kind: "blocked", reason: "CELL_OCCUPIED", x: at.x + 3 - cx, y: 2 });
});

describe("an idea on a raised surface", () => {
  it("an idea stands on a raised platform: its first level sits on the platform, and every column of it needs something to stand on", () => {
    const plan = lighthouse();
    const [cx, cz] = centreOf(plan);
    const platform: Cells = {};
    for (const [x, z] of plan.land) platform[`${x + at.x - cx},1,${z + at.z - cz}`] = { type: "grass", mine: false };
    const raised = { ...at, y: 1 };
    const view = guideView(plan, raised, world(platform), 0, "missing", null);
    expect(view.report.tone).toBe("ok");
    expect(Math.min(...view.report.ghost.map((g) => g.y))).toBe(2);
    expect(view.next).toMatchObject({ kind: "block", y: 2 });
    // on the ground the same platform is in the way
    expect(evaluateFit(plan, at, world(platform), 0).tone).toBe("bad");
    // a column of the platform missing: the plan would hang over it
    const [first] = plan.land;
    const holed = { ...platform };
    delete holed[`${first![0] + at.x - cx},1,${first![1] + at.z - cz}`];
    const hanging = evaluateFit(plan, raised, world(holed), 0);
    expect(hanging.tone).toBe("bad");
    expect(hanging.obstructions[0]).toMatchObject({ kind: "support", y: 1 });
    // the plan built on the platform finishes the guide
    const built: Cells = { ...platform };
    for (const e of plan.elements) built[`${e.x + at.x - cx},${e.y + 1},${e.z + at.z - cz}`] = { type: e.type, mine: true };
    expect(guideView(plan, raised, world(built), 0, "missing", null).next.kind).toBe("done");
    // the platform reaches out over a bridge: the server builds over any piece at sea level, so nothing is missing under it
    const [bx, bz] = [first![0] + at.x - cx, first![1] + at.z - cz];
    const noLand = (x: number, z: number) => x !== bx || z !== bz;
    const bridge: Cells = { [`${bx},0,${bz}`]: { type: "bridge_wood", mine: false } };
    const over = guideView(plan, raised, world({ ...platform, ...bridge }, noLand), 0, "missing", null);
    expect(over.report).toMatchObject({ tone: "ok", missingLand: 0 });
    expect(over.next).toMatchObject({ kind: "block", y: 2 });
    // at ground level a bridge is no ground, and over open water the platform's column still lacks it
    expect(evaluateFit(plan, at, world(bridge, noLand), 0).missingLand).toBe(1);
    expect(evaluateFit(plan, raised, world(platform, noLand), 0).missingLand).toBe(1);
    // a home ignores the level: it always stands on the ground
    const home = homeTry(defaultRecipe("cottage"));
    expect(evaluateFit(home, { ...at, y: 3 }, world({}), 0).ghost.some((g) => g.y === 1)).toBe(true);
  });

  it("a plant or a street piece cannot stand on a platform that is not land: the preview says so", () => {
    const plan = { ...lighthouse(), land: [[0, 0] as [number, number]], optionalLand: [],
      elements: [{ x: 0, y: 1, z: 0, type: "bench", rot: 0, role: "special" as const, required: true }] };
    const on = (type: string) => evaluateFit(plan, { ...at, y: 1 }, world({ "40,1,40": { type, mine: false } }), 0);
    expect(on("stone")).toMatchObject({ tone: "bad", obstructions: [{ kind: "ground", type: "stone" }] });
    expect(on("grass")).toMatchObject({ tone: "ok", obstructions: [] });
  });

  it("the surface under the pointer: a cube carries, a plant or a floor tile does not, the top of the world is a limit", () => {
    const column: Record<number, string> = { 1: "stone", 2: "stone", 3: "solar_panel" };
    expect(standLevel((y) => column[y], 2, 10)).toBe(2);
    expect(standLevel((y) => column[y], 3, 10)).toBe(2);
    expect(standLevel(() => undefined, 1, 10)).toBe(0);
    expect(standLevel(() => "stone", 60, 10)).toBeLessThanOrEqual(60 - 10);
  });
});
