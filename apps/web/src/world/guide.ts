import { placementError, type MapView, blockType, compatibleTypes, isFloorShape, type PlanElement } from "@typeguru/core";
import { nextChoices } from "./nextBlocks";
import { centreOf, evaluateFit, liftOf, type FitReport, type FitWorld, type PlanAnchor, type TryPlan } from "./homeFit";

/**
 * TG_013 stage 5: the building guide. Pure and local: it reads the loaded world around a plan through the same FitWorld the preview uses
 * and describes what is placed, what is missing and what to do next. It never writes, buys, removes or replaces anything, and it never
 * certifies a home: the server counts required placements itself (GET /api/v1/world/home); a browser percentage is only a hint.
 */

export type GuideMode = "full" | "layer" | "missing" | "hidden";
export const GUIDE_MODES: readonly GuideMode[] = ["missing", "layer", "full", "hidden"];

/** a saved ordinary guide (a home's guide is rebuilt from the server recipe and is never kept here) */
export interface GuideProject {
  id: string;
  rot: number;
  /** the cell the plan's centre stands on, and the level of the surface under it (absent: the ground) */
  anchor: PlanAnchor;
  /** the person's palette: a plan material -> a compatible one, shown in the picture and offered as the suggestion */
  palette: Record<string, string>;
  mode: GuideMode;
  /** the layer shown in layer mode; null follows the lowest layer that still has something to place */
  layer: number | null;
  collapsed: boolean;
}

export type BlockStep = { kind: "block"; x: number; y: number; z: number; type: string; rot: number; options: string[] };
export type NextStep =
  | { kind: "land"; x: number; z: number }
  | { kind: "reach" }
  | BlockStep
  | { kind: "loading"; x: number; z: number }
  | { kind: "blocked"; x: number; y: number; z: number; type: string; reason: string }
  | { kind: "tree" }
  | { kind: "done" };

export interface GuidePhases {
  land: { done: number; total: number };
  structure: { done: number; total: number };
  /** the personal tree (homes only): total 0 for an ordinary plan */
  planting: { done: number; total: number };
}

export interface GuideView {
  report: FitReport;
  phases: GuidePhases;
  /** the layers that still have something to place, ascending */
  layers: number[];
  layer: number | null;
  next: NextStep;
  /** D240: the blocks to offer in turn when `next` is a block (`next` is the first) */
  choices: BlockStep[];
  /** the blocks to draw as the picture, for the chosen mode */
  ghost: FitReport["ghost"];
}

/** the plan with the person's palette applied: only a compatible material is accepted (the same shape and role), anything else is ignored */
export function applyPalette(plan: TryPlan, palette: Record<string, string>): TryPlan {
  if (!Object.keys(palette).length) return plan;
  const swap = new Map<string, string>();
  for (const e of plan.elements) {
    const want = palette[e.type];
    if (want && want !== e.type && compatibleTypes(e).includes(want)) swap.set(e.type, want);
  }
  if (!swap.size) return plan;
  return { ...plan, elements: plan.elements.map((e) => (swap.has(e.type) ? { ...e, type: swap.get(e.type)! } : e)) };
}

/** the distinct materials of a plan, with what each may be swapped for (the palette's choices) */
export function paletteChoices(plan: TryPlan): Array<{ type: string; count: number; options: string[] }> {
  const by = new Map<string, { el: PlanElement; count: number }>();
  for (const e of plan.elements) {
    if (!e.required) continue;
    const have = by.get(e.type);
    if (have) have.count++;
    else by.set(e.type, { el: e, count: 1 });
  }
  return [...by.values()]
    .map(({ el, count }) => ({ type: el.type, count, options: compatibleTypes(el) }))
    .filter((c) => c.options.length > 1)
    .sort((a, b) => b.count - a.count);
}

export function guideView(plan: TryPlan, anchor: PlanAnchor, world: FitWorld, balance: number, mode: GuideMode, layer: number | null, treePlanted = false): GuideView {
  const report = evaluateFit(plan, anchor, world, balance);
  const missingRequired = report.ghost.filter((g) => g.required);
  const layers = [...new Set(missingRequired.map((g) => g.y))].sort((a, b) => a - b);
  const shownLayer = layer !== null && layers.includes(layer) ? layer : (layers[0] ?? null);
  const phases: GuidePhases = {
    land: { done: Math.max(0, plan.land.length - report.missingLand), total: plan.land.length },
    structure: { done: report.blocks.have, total: report.blocks.total },
    planting: { done: plan.treeCells.length && treePlanted ? 1 : 0, total: plan.treeCells.length ? 1 : 0 },
  };

  let ghost: FitReport["ghost"] = [];
  if (mode === "full") ghost = report.ghost;
  else if (mode === "missing") ghost = missingRequired;
  else if (mode === "layer") ghost = report.ghost.filter((g) => g.y === shownLayer);

  // in layer mode "next" follows the layer shown: the material and the place to put it are those of that layer (2026-12-16, owner)
  const pointAt = mode === "layer" && shownLayer !== null ? missingRequired.filter((g) => g.y === shownLayer) : missingRequired;
  const steps = nextStep(plan, anchor, world, report, phases, pointAt);
  const next = Array.isArray(steps) ? steps[0]! : steps;
  return { report, phases, layers, layer: shownLayer, next, choices: Array.isArray(steps) ? steps : [], ghost };
}

function nextStep(plan: TryPlan, anchor: PlanAnchor, world: FitWorld, report: FitReport, phases: GuidePhases, missing: FitReport["ghost"]): NextStep | BlockStep[] {
  const [cx, cz] = [anchor.x, anchor.z];
  const lift = liftOf(plan, anchor);
  const dist = (x: number, z: number) => Math.abs(x - cx) + Math.abs(z - cz);
  if (report.unknownColumns > 0 && report.blocks.total === 0) return { kind: "loading", x: cx, z: cz };
  if (report.missingLand > 0) {
    // land grows from the shore one cell at a time: the nearest missing column that touches ground
    const cells = report.marks.filter((m) => m.tone === "warn");
    const reachable = cells
      .filter((m) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => world.ground(m.x + dx!, m.z + dz!)))
      .sort((a, b) => dist(a.x, a.z) - dist(b.x, b.z));
    const first = reachable[0];
    return first ? { kind: "land", x: first.x, z: first.z } : { kind: "reach" };
  }
  // Use the same attachment and shape checks as the build cursor, including lateral support.
  const map: MapView = {
    land: 1,
    has: (x, y, z) => (y === 0 && world.ground(x, z)) || !!world.at(x, y, z),
    typeAt: (x, y, z) => world.at(x, y, z)?.type,
    decorRots: world.decorRots,
  };
  const [mx, mz] = centreOf(plan);
  // a floor comes after the walls of its level (a home's ground storey is floored once its first row of walls stands)
  const flat = (type: string) => (isFloorShape(type) ? 1 : 0);
  const ordered = [...missing].sort((a, b) => a.y - b.y || flat(a.type) - flat(b.type) || dist(a.x, a.z) - dist(b.x, b.z));
  let blocked: NextStep | undefined;
  const step = ({ type, x, y, z, rot }: FitReport["ghost"][number]): BlockStep => {
    const el = plan.elements.find(e => e.x === x - cx + mx && e.z === z - cz + mz && e.y + lift === y && e.type === type && e.rot === rot);
    const options = el ? compatibleTypes(el).filter(t => !!blockType(t)) : [type];
    return { kind: "block", x, y, z, type, rot, options };
  };
  const first = ordered.findIndex(({ type, x, y, z, rot }) => {
    const reason = placementError(map, type, x, y, z, rot);
    if (reason) blocked ??= { kind: "blocked", type, x, y, z, reason };
    return !reason;
  });
  if (first >= 0) return nextChoices(ordered.slice(first), (b) => !placementError(map, b.type, b.x, b.y, b.z, b.rot)).map(step);
  if (report.unknownColumns) return { kind: "loading", x: cx, z: cz };
  if (phases.structure.done < phases.structure.total) {
    // every wrong block, not only the first few things listed in the way
    for (const o of report.wrong) {
      const el = plan.elements.find(e => e.required && e.x === o.x - cx + mx && e.z === o.z - cz + mz && e.y + lift === o.y);
      if (el) return { kind: "blocked", x: o.x, y: o.y, z: o.z, type: el.type, reason: "CELL_OCCUPIED" };
    }
  }
  if (blocked) return blocked;
  if (phases.planting.total && !phases.planting.done) return { kind: "tree" };
  return { kind: "done" };
}

