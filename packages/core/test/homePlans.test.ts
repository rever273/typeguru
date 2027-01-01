import { describe, expect, it } from "vitest";
import { blockType, cellKey, isSpecial, isWallDecor, placementError, wallBehind, type MapView } from "../src/world.js";
import { FAMILY_SPECS, HOME_BOUNDS, HOME_FAMILIES, HOME_RECIPE_VERSION, HOME_TUNING, ROLE_SETS, compatibleTypes, defaultRecipe, planHome, randomRecipe, recipeProblem, satisfies, seededRandom, upgradeRecipe, type HomePlan } from "../src/homePlans.js";
import { TREE_CLEAR_HEIGHT, plaqueSupport, treeStage } from "../src/homeTree.js";

type El = { x: number; y: number; z: number; type: string; rot: number };

/** places a plan level by level as a person would: every block must pass the page's own rules (support may need its neighbour first) */
function buildErrors(elements: readonly El[], landCols: Iterable<[number, number]>): string[] {
  const whole = new Map<string, El>();
  const decor = new Map<string, El[]>();
  const columns = new Set([...landCols].map(([x, z]) => `${x},${z}`));
  const map: MapView = {
    has: (x, y, z) => (y === 0 ? columns.has(`${x},${z}`) : whole.has(cellKey(x, y, z)) || decor.has(cellKey(x, y, z))),
    typeAt: (x, y, z) => (y === 0 ? (columns.has(`${x},${z}`) ? "grass" : undefined) : (whole.get(cellKey(x, y, z)) ?? decor.get(cellKey(x, y, z))?.[0])?.type),
    rotAt: (x, y, z) => (whole.get(cellKey(x, y, z)) ?? decor.get(cellKey(x, y, z))?.[0])?.rot,
    decorRots: (x, y, z) => decor.get(cellKey(x, y, z))?.map((b) => b.rot) ?? [],
    land: 1,
  };
  const errors: string[] = [];
  for (const y of [...new Set(elements.map((b) => b.y))].sort((a, b) => a - b)) {
    let left = elements.filter((b) => b.y === y).sort((a, b) => Number(isWallDecor(a.type)) - Number(isWallDecor(b.type)));
    for (let moved = true; moved && left.length; ) {
      moved = false;
      const next: El[] = [];
      for (const b of left) {
        const why = placementError(map, b.type, b.x, b.y, b.z, b.rot);
        if (why === "NO_SUPPORT" || why === "NO_WALL") {
          next.push(b);
          continue;
        }
        if (why) errors.push(`${b.type}@${b.x},${b.y},${b.z}: ${why}`);
        moved = true;
        if (isWallDecor(b.type)) decor.set(cellKey(b.x, b.y, b.z), [...(decor.get(cellKey(b.x, b.y, b.z)) ?? []), b]);
        else whole.set(cellKey(b.x, b.y, b.z), b);
      }
      left = next;
    }
    for (const b of left) errors.push(`${b.type}@${b.x},${b.y},${b.z}: ${placementError(map, b.type, b.x, b.y, b.z, b.rot)}`);
  }
  return errors;
}

const connected = (cells: Array<[number, number]>): boolean => {
  const all = new Set(cells.map(([x, z]) => `${x},${z}`));
  const seen = new Set<string>();
  const stack = [cells[0]!];
  while (stack.length) {
    const [x, z] = stack.pop()!;
    const k = `${x},${z}`;
    if (seen.has(k) || !all.has(k)) continue;
    seen.add(k);
    stack.push([x + 1, z], [x - 1, z], [x, z + 1], [x, z - 1]);
  }
  return seen.size === all.size;
};

function check(plan: HomePlan, label: string): void {
  const r = plan.recipe;
  // legal order: required elements first on their own land, then the optional ones
  expect(buildErrors(plan.elements, [...plan.land, ...plan.optionalLand]), label).toEqual([]);
  expect(connected([...plan.land, ...plan.optionalLand]), `${label} land`).toBe(true);
  expect(connected(plan.land), `${label} required land`).toBe(true);
  // no two blocks in a cell (wall decor may share a cell on different walls)
  const seen = new Set<string>();
  for (const e of plan.elements) {
    const k = `${e.x},${e.y},${e.z}${isWallDecor(e.type) ? `#${e.rot}` : ""}`;
    expect(seen.has(k), `${label} overlap ${k}`).toBe(false);
    seen.add(k);
    expect(satisfies(e, e.type)).toBe(true);
    const t = blockType(e.type)!;
    expect(t.sale !== false && !isSpecial(t), `${label} ${e.type} open`).toBe(true);
    if (e.role in ROLE_SETS) expect(ROLE_SETS[e.role]!.includes(e.type), `${label} ${e.role}:${e.type}`).toBe(true);
  }
  expect(plan.treeCells.length, `${label} tree`).toBeGreaterThan(0);
  const occupied = new Set([...plan.land, ...plan.optionalLand].map(([x, z]) => `${x},${z}`));
  for (const [x, z] of plan.treeCells) expect(occupied.has(`${x},${z}`)).toBe(false);
  expect(plan.plaque, `${label} plaque`).not.toBeNull();
  const wall = plan.elements.find((e) => e.x === plan.plaque!.x + wallBehind(plan.plaque!.rot)[0] && e.z === plan.plaque!.z + wallBehind(plan.plaque!.rot)[1] && e.y === plan.plaque!.y);
  expect(wall?.role, `${label} plaque wall`).toBe("wall");
  expect(plan.elements.some((e) => e.x === plan.plaque!.x && e.y === plan.plaque!.y && e.z === plan.plaque!.z), `${label} plaque free`).toBe(false);
  // the plot is bounded
  expect(plan.size.width + 2 * HOME_TUNING.yard).toBeLessThanOrEqual(HOME_BOUNDS.plot);
  expect(plan.size.depth + 2 * HOME_TUNING.yard).toBeLessThanOrEqual(HOME_BOUNDS.plot);
  expect(r.v).toBe(HOME_RECIPE_VERSION);
}

describe("TG_013 stage 2: home plans", () => {
  it("every material set holds only open, on-sale pieces of the right shape", () => {
    for (const [role, ids] of Object.entries(ROLE_SETS)) {
      const shapes = new Set(ids.map((id) => blockType(id)?.shape));
      expect(ids.every((id) => blockType(id) && blockType(id)!.sale !== false && !isSpecial(blockType(id)!)), role).toBe(true);
      // a role never mixes shapes except walls/windows which are all whole cubes
      if (role === "roofSlope") expect([...shapes]).toEqual(["roof"]);
      if (role === "door") expect([...shapes]).toEqual(["door"]);
      if (role === "chimney") expect([...shapes]).toEqual(["chimney"]);
      if (role === "window" || role === "wall" || role === "trim" || role === "roofCube") expect(shapes.has("roof")).toBe(false);
    }
    expect(satisfies({ type: "plaster_white", role: "window" }, "plaster_white")).toBe(true);
    expect(satisfies({ type: "window_white", role: "window" }, "plaster_white")).toBe(false);
    expect(satisfies({ type: "window_white", role: "window" }, "glass_block")).toBe(true);
    expect(satisfies({ type: "roof_red", role: "roofSlope" }, "roof_tiles")).toBe(false);
    expect(satisfies({ type: "battlement", role: "special" }, "spire_red")).toBe(false);
    expect(compatibleTypes({ type: "roof_red", role: "roofSlope" })).toContain("roof_slate");
    expect(compatibleTypes({ type: "spire_slate", role: "special" })).toEqual(["spire_slate"]);
    // a plank deck is never offered as a slab (nothing could stand on it); a planned slab may be planks
    expect(compatibleTypes({ type: "oak_planks", role: "deck" })).not.toContain("slab_wood");
    expect(compatibleTypes({ type: "slab_wood", role: "deck" })).toEqual(expect.arrayContaining(["slab_wood", "oak_planks"]));
  });

  it("chimneys are real, priced, topless pieces", () => {
    for (const id of ["chimney_brick", "chimney_stone", "chimney_dark"]) expect(blockType(id)).toMatchObject({ shape: "chimney", cost: 15, cat: "architecture" });
  });

  it("has eight families, each with a valid default", () => {
    expect(HOME_FAMILIES.length).toBe(8);
    for (const f of HOME_FAMILIES) {
      expect(recipeProblem(defaultRecipe(f)), f).toBeNull();
      check(planHome(defaultRecipe(f)), f);
    }
  });

  it("regenerates the same plan from the same recipe and the same random seed", () => {
    for (const f of HOME_FAMILIES) {
      const a = randomRecipe(f, seededRandom(7));
      const b = randomRecipe(f, seededRandom(7));
      expect(a).toEqual(b);
      expect(planHome(a)).toEqual(planHome(JSON.parse(JSON.stringify(a))));
    }
  });

  it("builds legally, connected, with a tree and a plaque place, for many random designs and all four turns", () => {
    for (const f of HOME_FAMILIES)
      for (let seed = 1; seed <= 25; seed++) {
        const base = randomRecipe(f, seededRandom(seed * 977 + f.length));
        for (const rot of [0, 1, 2, 3] as const) check(planHome({ ...base, rot }), `${f}#${seed}/${rot}`);
      }
}, 30_000);

  it("every option the family offers works in some combination (porch, wing, chimney, every roof, every size)", () => {
    for (const f of HOME_FAMILIES) {
      const s = FAMILY_SPECS[f];
      const seenRoofs = new Set<number>();
      let porch = false;
      let wing = false;
      let chimney = false;
      for (let seed = 1; seed <= 80; seed++) {
        const r = randomRecipe(f, seededRandom(seed * 31));
        seenRoofs.add(r.roofKind);
        porch ||= r.porch;
        wing ||= r.wing;
        chimney ||= r.chimney;
      }
      expect([...seenRoofs].sort(), f).toEqual([...s.roofKinds].sort());
      expect(porch, `${f} porch`).toBe(s.porch !== "no");
      expect(wing, `${f} wing`).toBe(s.wing);
      if (f !== "castle") expect(chimney, `${f} chimney`).toBe(true);
    }
  });

  it("rejects impossible or hostile recipes", () => {
    const base = defaultRecipe("cottage");
    expect(recipeProblem({ ...base, w: 40 })).toBe("SIZE");
    expect(recipeProblem({ ...base, family: "nope" as never })).toBe("FAMILY");
    expect(recipeProblem({ ...base, wall: "window_white" })).toBe("MATERIAL");
    expect(recipeProblem({ ...base, roof: "roof_tiles" })).toBe("MATERIAL");
    expect(recipeProblem({ ...base, wall: "crystal_tree" })).toBe("MATERIAL");
    expect(recipeProblem({ ...defaultRecipe("modern"), porch: true })).toBe("PORCH");
    expect(recipeProblem({ ...defaultRecipe("beach"), porch: false })).toBe("PORCH");
    expect(recipeProblem({ ...base, v: 99 })).toBe("VERSION");
    // an even-deep gable has no ridge cube to stand a chimney on
    expect(recipeProblem({ ...base, d: 6, roofKind: 0, chimney: true })).toBe("CHIMNEY");
    expect(recipeProblem({ ...base, d: 5, roofKind: 0, chimney: true })).toBeNull();
    expect(() => planHome({ ...base, w: 40 })).toThrow();
  });

  it("reports the cost of the cheapest starter", () => {
    const costs = HOME_FAMILIES.map((f) => ({ f, ...planHome(defaultRecipe(f)).cost, size: planHome(defaultRecipe(f)).size }));
    console.log("STARTERS " + JSON.stringify(costs));
    const cheapest = Math.min(...costs.map((c) => c.total));
    expect(cheapest).toBeGreaterThan(0);
  });
});

describe("TG_013 stage 6: tree growth", () => {
  it("stages begin exactly at 0, 10k, 50k, 250k and 1M lifetime characters", () => {
    const at = (n: number) => treeStage(n);
    expect([0, 9_999, 10_000, 49_999, 50_000, 249_999, 250_000, 999_999, 1_000_000, 5_000_000].map(at)).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4]);
  });
  it("every family's plaque hangs on a required wall cell and a tree cell is a free yard cell", () => {
    for (const family of HOME_FAMILIES) {
      const plan = planHome(defaultRecipe(family));
      if (plan.plaque) {
        const wall = plaqueSupport(plan.plaque);
        expect(plan.elements.some((e) => e.required && e.x === wall.x && e.y === wall.y && e.z === wall.z)).toBe(true);
      }
      expect(plan.treeCells.length).toBeGreaterThan(0);
      for (const [x, z] of plan.treeCells) expect(plan.elements.some((e) => e.x === x && e.z === z && e.y >= 1 && e.y <= TREE_CLEAR_HEIGHT)).toBe(false);
    }
  });
});

it("keeps old plot geometry while new cottages use one yard cell and no obligatory flower row", () => {
  const r = defaultRecipe("cottage");
  const old = planHome({ ...r, v: 1 });
  expect(old.size.depth).toBe(6);
  expect(old.yard).toContainEqual([-2, -2]);
  const current = planHome(r);
  expect(current.size.depth).toBe(5);
  expect(current.yard).not.toContainEqual([-2, -2]);
  expect(planHome({ ...defaultRecipe("beach"), wing: true }).size.width).toBe(8);
});

it("keeps tree trunks clear of the plaque at every turn", () => {
  for (const family of HOME_FAMILIES) for (const rot of [0, 1, 2, 3] as const) {
    const { plaque, treeCells } = planHome({ ...defaultRecipe(family), entry: 1, rot });
    expect(plaque).toBeTruthy();
    expect(treeCells).not.toContainEqual([plaque!.x, plaque!.z]);
  }
});

it("v3 floors the ground storey inside its walls; older recipes keep their plans", () => {
  expect(ROLE_SETS.floor!.every((id) => blockType(id)?.shape === "floor")).toBe(true);
  for (const family of HOME_FAMILIES) for (const wing of [false, true]) {
    const r = { ...defaultRecipe(family), wing: wing && FAMILY_SPECS[family].wing };
    const plan = planHome(r);
    const floors = plan.elements.filter((e) => e.role === "floor");
    expect(floors.length, family).toBeGreaterThan(0);
    const groundY = family === "beach" ? 3 : 1;
    for (const e of floors) {
      expect(e.required).toBe(true);
      expect(e.type).toBe(r.floor);
      expect(e.y).toBe(groundY);
      expect(plan.land).toContainEqual([e.x, e.z]);
    }
    // the body's interior on the ground storey is fully floored
    const { w, d } = r;
    const inner = (w - 2) * (d - 2);
    expect(floors.length).toBeGreaterThanOrEqual(inner);
    expect(planHome({ ...r, v: 2 }).elements.some((e) => e.role === "floor")).toBe(false);
  }
  expect(recipeProblem({ ...defaultRecipe("cottage"), floor: undefined })).toBe("MATERIAL");
  expect(recipeProblem({ ...defaultRecipe("cottage"), floor: "asphalt" })).toBe("MATERIAL");
  expect(recipeProblem({ ...defaultRecipe("cottage"), v: 2, floor: undefined })).toBeNull();
  const old = { ...defaultRecipe("japanese"), v: 2, floor: undefined };
  expect(upgradeRecipe(old)).toMatchObject({ v: HOME_RECIPE_VERSION, floor: "tatami" });
  expect(upgradeRecipe({ ...old, floor: "slate_floor" }).floor).toBe("slate_floor");
});
