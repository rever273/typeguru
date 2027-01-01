import { WORLD, blockType, isFlat, isGroundOnly, isTopless, isWallDecor, planHome, roleOfType, satisfies, turnElements, type HomeRecipe, type PlanElement } from "@typeguru/core";
import type { Idea } from "./ideas";

/**
 * TG_013 stage 3: trying a design on the map. Everything here is local and read-only: a plan (a saved-style home recipe or an ordinary
 * idea) is placed at an anchor, checked against the part of the world this page has loaded, and described as a report. Nothing is
 * debited, locked, reserved or written; the server will recheck everything when a build really starts (stage 4).
 */

/** a plan to try: what stage 3 needs from a home plan or an idea */
export interface TryPlan {
  /** "home:<family>" or the idea's id: the name key */
  id: string;
  kind: "home" | "idea";
  elements: PlanElement[];
  /** columns carrying required elements */
  land: Array<[number, number]>;
  /** columns only optional elements stand on */
  optionalLand: Array<[number, number]>;
  yard: Array<[number, number]>;
  /** yard cells where the personal tree could be planted (homes only) */
  treeCells: Array<[number, number]>;
  size: { width: number; depth: number; height: number };
}

export function homeTry(recipe: HomeRecipe): TryPlan {
  const p = planHome(recipe);
  return { id: `home:${recipe.family}`, kind: "home", elements: p.elements, land: p.land, optionalLand: p.optionalLand, yard: p.yard, treeCells: p.treeCells, size: p.size };
}

/** an ordinary idea turned `rot` quarter turns; no yard and no tree (an ordinary project never claims land) */
export function ideaTry(idea: Idea, rot: number): TryPlan {
  const base: PlanElement[] = idea.blocks.map((b) => ({ ...b, role: roleOfType(b.type).role, required: true }));
  const elements = turnElements(base, rot);
  const columns = new Map<string, [number, number]>();
  for (const e of elements) columns.set(`${e.x},${e.z}`, [e.x, e.z]);
  const xs = elements.map((e) => e.x);
  const zs = elements.map((e) => e.z);
  return {
    id: idea.id,
    kind: "idea",
    elements,
    land: [...columns.values()],
    optionalLand: [],
    yard: [],
    treeCells: [],
    size: { width: Math.max(...xs) - Math.min(...xs) + 1, depth: Math.max(...zs) - Math.min(...zs) + 1, height: Math.max(...elements.map((e) => e.y)) },
  };
}

/** what the page knows of the world around the plan (all read from loaded chunks) */
export interface FitWorld {
  /** the block in a cell, with whether it is this person's own */
  at(x: number, y: number, z: number, decorRot?: number): { type: string; mine: boolean } | undefined;
  decorRots?(x: number, y: number, z: number): readonly number[];
  /** is there ground (y = 0) */
  ground(x: number, z: number): boolean;
  /** inside a monument's reserved land */
  protectedPlot?(x: number, z: number): boolean;
  reserved(x: number, z: number): boolean;
  /** has this column's chunk been loaded and checked */
  known(x: number, z: number): boolean;
}

type FitTone = "ok" | "warn" | "bad" | "unknown";

interface Obstruction {
  kind: "plot" | "occupied" | "foreign" | "monument" | "yard" | "support" | "ground";
  x: number;
  y: number;
  z: number;
  /** the block in the way (absent for a monument) */
  type?: string;
}

export interface FitReport {
  tone: FitTone;
  /** columns whose chunk is not loaded */
  unknownColumns: number;
  /** ground the home itself still needs, one column each: built by hand, never filled in */
  missingLand: number;
  /** optional or yard ground that is missing (not required) */
  missingYard: number;
  /** the number of separate missing areas that touch no existing land: reaching them costs an unknown number of blocks */
  detached: number;
  obstructions: Obstruction[];
  /** required elements: total, already standing (compatible and this person's own), and left to place */
  blocks: { total: number; have: number; left: number };
  /** the required cells where something stands that the plan does not accept (any other block of the right kind would do, this one is of another kind): it is not counted */
  wrong: Array<{ x: number; y: number; z: number; type: string }>;
  /** remaining cost in characters: missing land and the blocks still to place at base prices (a lower bound: prices depend on neighbours) */
  cost: { land: number; structure: number; total: number };
  /** characters still missing given the balance (0 when affordable) */
  missingCharacters: number;
  /** the tree: ready (a free cell on ground), needsLand (a free cell lacks ground), blocked or none (an ordinary idea) */
  tree: "ready" | "needsLand" | "blocked" | "none";
  /** the markers to draw on the ground, in world coordinates */
  marks: Array<{ x: number; z: number; tone: FitTone | "yard" }>;
  /** the blocks to draw as a ghost, in world coordinates */
  ghost: Array<{ x: number; y: number; z: number; type: string; rot: number; required: boolean }>;
}

const SHOWN_OBSTRUCTIONS = 3;

/** where a plan is tried: the cell its centre stands on and, for an ordinary idea, the level of the surface it stands on (0 = the ground) */
export interface PlanAnchor {
  x: number;
  z: number;
  /** an idea may stand on a raised surface (a platform somebody built): its first level is then y + 1; a home always stands on the ground */
  y?: number;
}

/** the level a plan's own y = 0 sits at in the world */
export function liftOf(plan: Pick<TryPlan, "kind">, anchor: PlanAnchor): number {
  return plan.kind === "idea" ? Math.max(0, Math.floor(anchor.y ?? 0)) : 0;
}

/** a block a plan can stand on: a whole cube (not a floor tile, a slab, a roof, a plant or a piece of furniture) */
export function carries(type: string | undefined): boolean {
  return !!type && blockType(type)?.shape === "cube" && !isFlat(type) && !isTopless(type);
}

/**
 * The surface under the pointer an idea would stand on: the block pointed at when it can carry, else the first one below it that can (or
 * the ground); never so high that the plan would rise above the world's top.
 */
export function standLevel(typeAt: (y: number) => string | undefined, y: number, height: number): number {
  let level = Math.min(y, WORLD.maxY - height);
  while (level > 0 && !carries(typeAt(level))) level--;
  return Math.max(0, level);
}

/** the plan's own origin at its centre: the anchor is the cell under the pointer */
export function centreOf(plan: Pick<TryPlan, "land" | "optionalLand">): [number, number] {
  const all = [...plan.land, ...plan.optionalLand];
  const xs = all.map((p) => p[0]);
  const zs = all.map((p) => p[1]);
  return [Math.floor((Math.min(...xs) + Math.max(...xs)) / 2), Math.floor((Math.min(...zs) + Math.max(...zs)) / 2)];
}

/** missing ground: a missing area is reachable when a cell of it touches existing ground (land grows from the shore, one cell at a time) */
function detachedAreas(missing: ReadonlySet<string>, missingYard: ReadonlySet<string>, world: FitWorld): number {
  const missingAll = new Set([...missing]);
  const seen = new Set<string>();
  let detached = 0;
  for (const start of missingAll) {
    if (seen.has(start)) continue;
    let touches = false;
    const stack = [start];
    while (stack.length) {
      const k = stack.pop()!;
      if (seen.has(k) || !(missingAll.has(k) || missingYard.has(k))) continue;
      seen.add(k);
      const [x, z] = k.split(",").map(Number) as [number, number];
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        if (world.ground(x + dx, z + dz) && world.known(x + dx, z + dz)) touches = true;
        stack.push(`${x + dx},${z + dz}`);
      }
    }
    if (!touches) detached++;
  }
  return detached;
}

/** the tree: any yard cell with ground and nothing standing on it (or one that only lacks ground) */
function treeState(plan: TryPlan, ox: number, oz: number, bad: ReadonlySet<string>, world: FitWorld): FitReport["tree"] {
  let tree: FitReport["tree"] = plan.treeCells.length ? "blocked" : "none";
  for (const [x, z] of plan.treeCells) {
    const wx = x + ox;
    const wz = z + oz;
    if (!world.known(wx, wz) || world.reserved(wx, wz) || bad.has(`${wx},${wz}`)) continue;
    if (world.ground(wx, wz)) {
      tree = "ready";
      break;
    }
    tree = "needsLand";
  }
  return tree;
}

export function evaluateFit(plan: TryPlan, anchor: PlanAnchor, world: FitWorld, balance: number): FitReport {
  const [cx, cz] = centreOf(plan);
  const lift = liftOf(plan, anchor);
  const ox = anchor.x - cx;
  const oz = anchor.z - cz;
  const grassCost = blockType("grass")?.cost ?? 10;
  const obstructions: Obstruction[] = [];
  const bad = new Set<string>();
  const column = (x: number, z: number) => `${x + ox},${z + oz}`;
  let unknownColumns = 0;
  const unknown = new Set<string>();
  const missing = new Set<string>();
  const missingYard = new Set<string>();

  const note = (o: Obstruction, col: string) => {
    bad.add(col);
    if (obstructions.length < SHOWN_OBSTRUCTIONS * 4) obstructions.push(o);
  };
  const check = (x: number, z: number, requiredLand: boolean, yard: boolean) => {
    const wx = x + ox;
    const wz = z + oz;
    const col = `${wx},${wz}`;
    if (!world.known(wx, wz)) {
      unknown.add(col);
      unknownColumns++;
      return;
    }
    if (world.protectedPlot?.(wx, wz)) note({ kind: "plot", x: wx, y: 0, z: wz }, col);
    if (world.reserved(wx, wz)) note({ kind: "monument", x: wx, y: 1, z: wz }, col);
    // on a raised surface a bridge or a boat below will do: the server asks only for some block at sea level under what is built higher
    if (!world.ground(wx, wz) && !(lift > 0 && world.at(wx, 0, wz))) (requiredLand ? missing : missingYard).add(col);
    if (yard) {
      // the yard must be bare: nothing standing in the column above the ground (the bare ground itself may be anyone's)
      for (let y = 1; y <= WORLD.maxY; y++) {
        const b = world.at(wx, y, wz);
        if (b) {
          note({ kind: "yard", x: wx, y, z: wz, type: b.type }, col);
          break;
        }
      }
    }
  };
  for (const [x, z] of plan.land) check(x, z, true, false);
  for (const [x, z] of plan.optionalLand) check(x, z, false, false);
  for (const [x, z] of plan.yard) check(x, z, false, true);
  // on a raised surface every column of the plan's first level needs a block under it to stand on (the ground below still carries it all)
  if (lift > 0) {
    const under = new Set<string>();
    for (const e of plan.elements) {
      if (e.y !== 1) continue;
      const wx = e.x + ox;
      const wz = e.z + oz;
      const col = `${wx},${wz}`;
      if (under.has(col) || !world.known(wx, wz)) continue;
      under.add(col);
      const b = world.at(wx, lift, wz);
      if (!b || !carries(b.type)) note({ kind: "support", x: wx, y: lift, z: wz, ...(b ? { type: b.type } : {}) }, col);
      // D158: a plant or a street piece stands on land only: on a platform of anything else it can never be placed
      else if (isGroundOnly(e.type) && blockType(b.type)?.cat !== "terrain") note({ kind: "ground", x: wx, y: lift, z: wz, type: b.type }, col);
    }
  }

  // the elements: a compatible block of this person's own already standing counts as placed; anything else in the cell is in the way
  let total = 0;
  let have = 0;
  let structure = 0;
  const wrong: FitReport["wrong"] = [];
  const ghost: FitReport["ghost"] = [];
  for (const e of plan.elements) {
    const wx = e.x + ox;
    const wz = e.z + oz;
    const wy = e.y + lift;
    if (!world.known(wx, wz)) continue;
    const found = world.at(wx, wy, wz, isWallDecor(e.type) ? e.rot : undefined);
    const cost = blockType(e.type)?.cost ?? 0;
    if (e.required) total++;
    if (found && satisfies(e, found.type) && found.mine) {
      if (e.required) have++;
      continue;
    }
    if (found && (plan.kind === "idea" || !(blockType(found.type)?.cat === "decor" && blockType(e.type)?.cat === "decor"))) {
      if (e.required) {
        note({ kind: found.mine ? "occupied" : "foreign", x: wx, y: wy, z: wz, type: found.type }, `${wx},${wz}`);
        wrong.push({ x: wx, y: wy, z: wz, type: found.type });
      }
      continue;
    }
    if (e.required) structure += cost;
    ghost.push({ x: wx, y: wy, z: wz, type: e.type, rot: e.rot, required: e.required });
  }

  const detached = detachedAreas(missing, missingYard, world);
  const tree = treeState(plan, ox, oz, bad, world);

  const marks: FitReport["marks"] = [];
  const tone = (col: string, lacksGround: boolean): FitTone => (bad.has(col) ? "bad" : unknown.has(col) ? "unknown" : lacksGround ? "warn" : "ok");
  for (const [x, z] of plan.land) marks.push({ x: x + ox, z: z + oz, tone: tone(column(x, z), missing.has(column(x, z))) });
  for (const [x, z] of plan.optionalLand) marks.push({ x: x + ox, z: z + oz, tone: tone(column(x, z), false) === "bad" ? "bad" : "yard" });
  for (const [x, z] of plan.yard) marks.push({ x: x + ox, z: z + oz, tone: bad.has(column(x, z)) ? "bad" : "yard" });

  const landCost = missing.size * grassCost;
  const blocksLeft = total - have;
  const totalCost = landCost + structure;
  const overall: FitTone = bad.size ? "bad" : unknown.size ? "unknown" : missing.size || detached ? "warn" : "ok";
  return {
    tone: overall,
    unknownColumns,
    missingLand: missing.size,
    missingYard: missingYard.size,
    detached,
    obstructions: obstructions.slice(0, SHOWN_OBSTRUCTIONS),
    blocks: { total, have, left: blocksLeft },
    wrong,
    cost: { land: landCost, structure, total: totalCost },
    missingCharacters: Math.max(0, totalCost - balance),
    tree,
    marks,
    ghost,
  };
}
