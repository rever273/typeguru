import { communityBlocks, communityBlueprint, communityColumns, communityWant, inCommunityArea, restrictionAt, type CommunityBlock, type Restriction, type ZoneWorld } from "@typeguru/core";
import type { CommunityIdeaState } from "@typeguru/contracts";
import type { GuideMode } from "./guide";

/**
 * D211: what the community idea looks like on this screen. Pure and local, like the personal guide: it reads the loaded world through
 * `at`, never writes anything; the real progress is the server's (`CommunityIdeaState.placed`).
 */
export interface CommunityView {
  /** blocks of the blueprint standing here with the right type and turn (loaded chunks only) */
  have: number;
  total: number;
  /** blocks to draw as ghosts for the chosen mode */
  ghost: CommunityBlock[];
  /** the layers that still have something to place, ascending */
  layers: number[];
  layer: number | null;
  /** the next block to place: the lowest layer first, the nearest to the middle of the idea within it */
  next: CommunityBlock | null;
  /** some cell of the blueprint is in a chunk not loaded yet */
  loading: boolean;
}

export function communityView(
  idea: CommunityIdeaState,
  at: (x: number, y: number, z: number) => { type: string; rot: number } | undefined,
  known: (x: number, z: number) => boolean,
  mode: GuideMode,
  layer: number | null,
  /** the server's list of the blueprint's cells that do not stand (by index), for the cells of chunks not loaded here; null: not known yet */
  snapshot: ReadonlySet<number> | null = null,
  /** this person's seed: people get different next cells of the same layer, so two builders do not race for one cell */
  seed = 0,
): CommunityView | null {
  const bp = communityBlueprint(idea.id);
  if (!bp) return null;
  const all = communityBlocks(bp, idea);
  const missing: CommunityBlock[] = [];
  let have = 0;
  let loading = false;
  for (const [i, b] of all.entries()) {
    if (!known(b.x, b.z)) {
      if (!snapshot) loading = true;
      else if (snapshot.has(i)) missing.push(b);
      else have++;
      continue;
    }
    const there = at(b.x, b.y, b.z);
    if (there && there.type === b.type && there.rot === b.rot) have++;
    else missing.push(b);
  }
  const layers = [...new Set(missing.map((b) => b.y))].sort((a, b) => a - b);
  const shown = layer !== null && layers.includes(layer) ? layer : (layers[0] ?? null);
  // a cell holding something else is shown too (the server refuses anything but the blueprint's block there)
  const ghost = mode === "full" ? all.filter((b) => known(b.x, b.z) || snapshot) : mode === "missing" ? missing : mode === "layer" ? missing.filter((b) => b.y === shown) : [];
  const pool = mode === "layer" && shown !== null ? missing.filter((b) => b.y === shown) : missing;
  const next = pickNext(pool, seed);
  return { have, total: all.length, ghost, layers, layer: shown, next, loading };
}

const mix = (seed: number, b: CommunityBlock): number => {
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b.x, 0xc2b2ae35) ^ Math.imul(b.y + 977, 0x27d4eb2f) ^ Math.imul(b.z + 4099, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return (h ^ (h >>> 13)) >>> 0;
};

/**
 * the next block to place: the lowest layer that still has a gap, and in it the cell with the smallest hash of (this person's seed, the cell). The
 * pick is stable (it changes only when its own cell is filled) and differs from person to person, so builders working at once rarely meet.
 */
export function pickNext(missing: ReadonlyArray<CommunityBlock>, seed: number): CommunityBlock | null {
  let best: CommunityBlock | null = null;
  let bestHash = 0;
  for (const b of missing) {
    if (best && b.y > best.y) continue;
    const h = mix(seed, b);
    if (!best || b.y < best.y || h < bestHash) {
      best = b;
      bestHash = h;
    }
  }
  return best;
}

/**
 * the active community idea of this page (set by the page's hook, also for a person who left it: the server's rules, the plain price and the
 * island's land hold for everybody, only the ghosts, the hint and the panel are the person's own choice): a cell of its area costs the plain price
 */
let active: CommunityIdeaState | null = null;
export const setActiveCommunity = (idea: CommunityIdeaState | null): void => {
  active = idea;
};
export const inActiveCommunity = (x: number, z: number): boolean => {
  const bp = active && communityBlueprint(active.id);
  return !!bp && inCommunityArea(bp, active!, x, z);
};

/** the finished ideas' columns (locked for good, like a finished monument's land) */
let finished = new Set<string>();
export const setFinishedCommunity = (list: ReadonlyArray<{ id: string; x: number; z: number }>): void => {
  finished = new Set(list.flatMap((i) => { const bp = communityBlueprint(i.id); return bp ? communityColumns(bp, i).map(([x, z]) => `${x},${z}`) : []; }));
};
export const inFinishedCommunity = (x: number, z: number): boolean => finished.has(`${x},${z}`);
/** the rectangles of the monuments not reserved yet, closed as a whole (from the land route; the active monument's rectangle is not one) */
let zones: ZoneWorld["zones"] = [];
export const setClosedZones = (list: ZoneWorld["zones"]): void => {
  zones = list;
};
export const inClosedZone = (x: number, z: number): boolean => zones.some((r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1);

/**
 * D211, round 4: the shared rule of core (the Worker asks the same function) over what this page knows: the monuments' land (`reserved`, from the
 * engine), the zone of the monument being built, the finished community buildings and the active idea. D228: an administrator in admin mode
 * edits all of it (the database lets the role through too).
 */
export const restrictionOf = (reserved: (x: number, z: number) => boolean, adminOn: boolean, op: { kind: "build" | "destroy"; x: number; y: number; z: number; type?: string }): Restriction | null => {
  if (adminOn) return null;
  const bp = active && communityBlueprint(active.id);
  return restrictionAt(
    // D215: the land list is read once a page, so it may still hold the island that was waiting until now: the active idea's own rules apply there
    { reserved: (x, z) => (reserved(x, z) && !inActiveCommunity(x, z)) || finished.has(`${x},${z}`), zones, ideas: bp ? [{ blueprint: bp, origin: active! }] : [] },
    op,
  );
};

/** a place where no home, building or sketch goes: the active island and the finished buildings */
export const inCommunityNoGo = (x: number, z: number): boolean => inActiveCommunity(x, z) || inFinishedCommunity(x, z);

/** the turn the blueprint wants for a block of this type in this cell (null: not a cell of the active idea, or another block is wanted there) */
export const communityTurn = (x: number, y: number, z: number, type: string): number | null => {
  const bp = active && communityBlueprint(active.id);
  const want = bp && communityWant(bp, active!, x, y, z);
  return want && want.type === type ? want.rot : null;
};
/** the block the active idea wants in a cell, if any (for the hint on a refusal) */
export const communityWanted = (x: number, y: number, z: number): string | null => {
  const bp = active && communityBlueprint(active.id);
  return (bp && communityWant(bp, active!, x, y, z)?.type) || null;
};

export const communityOptedOut = (): boolean => !!active?.optedOut;

/** the hover line for a refused cell of the active idea: which block is wanted there (or that the cell stays empty) */
export const communityHint = (x: number, y: number, z: number, t: (key: string) => string): { key: string; values: { name: string }; bad: true; at: [number, number, number] } => {
  const wanted = communityWanted(x, y, z);
  // a person who left the idea gets the refusal without the name of the block (no hint)
  if (active?.optedOut) return { key: 'world.errors.COMMUNITY_OPTED', values: { name: '' }, bad: true, at: [x, y, z] };
  return { key: wanted ? 'world.errors.COMMUNITY_BLUEPRINT' : 'world.errors.COMMUNITY_EMPTY', values: { name: wanted ? t(`worldBlocks.${wanted}`) : '' }, bad: true, at: [x, y, z] };
};
