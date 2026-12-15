import { wallBehind } from "./world.js";
import { ROLE_SETS, type PlanElement } from "./homePlans.js";

/**
 * TG_013 stage 6: the personal tree. Growth is a pure function of the owner's lifetime validated practice characters
 * (owner_state.chars_total summed over the owner's languages, folded server-side from completed lessons): never of spending, building,
 * inactivity, XP or a timer.
 */
export const TREE_SPECIES = ["oak", "cherry", "maple", "pine"] as const;
export type TreeSpecies = (typeof TREE_SPECIES)[number];

/** the lifetime characters at which each of the five growth stages begins (stage 0 = a sapling from the first moment) */
export const TREE_STAGE_CHARS = [0, 10_000, 50_000, 250_000, 1_000_000] as const;

/** the cells above the tree's own ground cell that stay empty for good (the mature trunk and crown are decorative and live inside it) */
export const TREE_CLEAR_HEIGHT = 6;

export function treeStage(chars: number): 0 | 1 | 2 | 3 | 4 {
  let stage = 0;
  for (let i = 0; i < TREE_STAGE_CHARS.length; i++) if (chars >= TREE_STAGE_CHARS[i]!) stage = i;
  return stage as 0 | 1 | 2 | 3 | 4;
}

export const isTreeSpecies = (v: unknown): v is TreeSpecies => typeof v === "string" && (TREE_SPECIES as readonly string[]).includes(v);

/** every block type that satisfies a plan element (the element's own type and, when it belongs to a role set, the whole set) */
export function acceptedTypes(el: Pick<PlanElement, "type" | "role">): string[] {
  const set = ROLE_SETS[el.role];
  return set && set.includes(el.type) ? [...set] : [el.type];
}

/** the wall cell the name plaque hangs on, from the plaque's own cell and turn */
export function plaqueSupport(p: { x: number; y: number; z: number; rot: number }): { x: number; y: number; z: number } {
  const [dx, dz] = wallBehind(p.rot);
  return { x: p.x + dx, y: p.y, z: p.z + dz };
}
