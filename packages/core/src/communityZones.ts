import { communityVerdict, communityWant, inCommunityArea, type CommunityBlueprint, type CommunityOrigin } from "./communityIdeas.js";

/**
 * D211, round 4: ONE place that says whether a cell is locked or restricted by a shared build, for the Worker and for the page. The shared
 * builds are the monuments (their land, and the zone of one not approved yet) and the community ideas (the island of one being built, and the
 * columns of a finished one, which are reserved like a monument's). The database's trigger stays the authority for monuments (it cannot change
 * without the deploy check); this function is the same rule, so the page can refuse at once and the tests can compare the two.
 */
export interface ZoneWorld {
  /** is the column reserved (a monument's land, a finished community building's columns) */
  reserved(x: number, z: number): boolean;
  /** zones of monuments not approved yet: closed as a whole */
  zones: ReadonlyArray<{ x0: number; z0: number; x1: number; z1: number }>;
  /** the community ideas being built */
  ideas: ReadonlyArray<{ blueprint: CommunityBlueprint; origin: CommunityOrigin }>;
}

export type Restriction =
  /** a monument's land or zone, or a finished community building */
  | { code: "ZONE_RESERVED" }
  /** the island of an idea being built: only its own block of the cell; `wanted` is that block ("" when the cell stays empty), `rot` its turn */
  | { code: "COMMUNITY_BLUEPRINT"; wanted: string; rot: number | null }
  /** the island's land stays while the idea is being built */
  | { code: "COMMUNITY_LAND" };

/** the blueprint's own block of a build, or the reason it is refused (null rot with refused: not on an island) */
export function communityBuild(ideas: ZoneWorld["ideas"], x: number, y: number, z: number, type: string): { rot: number | null; refused: { type: string } | null } {
  for (const i of ideas) {
    if (communityVerdict(i.blueprint, i.origin, x, y, z, type) === "outside") continue;
    const want = communityWant(i.blueprint, i.origin, x, y, z);
    return want && want.type === type ? { rot: want.rot, refused: null } : { rot: null, refused: { type: want?.type ?? "" } };
  }
  return { rot: null, refused: null };
}

/** why a change of the world at a cell is not allowed to an ordinary builder (null: no shared build says no) */
export function restrictionAt(w: ZoneWorld, op: { kind: "build" | "destroy"; x: number; y: number; z: number; type?: string }): Restriction | null {
  if (w.reserved(op.x, op.z) || w.zones.some((r) => op.x >= r.x0 && op.x <= r.x1 && op.z >= r.z0 && op.z <= r.z1)) return { code: "ZONE_RESERVED" };
  if (op.kind === "destroy") return op.y === 0 && w.ideas.some((i) => inCommunityArea(i.blueprint, i.origin, op.x, op.z)) ? { code: "COMMUNITY_LAND" } : null;
  const rule = communityBuild(w.ideas, op.x, op.y, op.z, op.type ?? "");
  return rule.refused ? { code: "COMMUNITY_BLUEPRINT", wanted: rule.refused.type, rot: null } : null;
}
