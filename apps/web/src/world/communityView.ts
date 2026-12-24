import { communityBlocks, communityBlueprint, communityBuilding, communityWant, inCommunityArea, placeIn, placementError, sharedRule, type CommunityBlock, type Restriction, type SharedBuilding } from "@typeguru/core";
import type { CommunityIdeaState, CommunityLand } from "@typeguru/contracts";
import type { GuideMode } from "./guide";
import { cellOf, nextChoices } from "./nextBlocks";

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
  /** D240: `next` and a few others that can be placed now, of other materials first, for somebody who cannot find that one */
  choices: CommunityBlock[];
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
  /** the gaps and what stands in them: the choices below are looked for again only when this changes (the panel looks every second) */
  let gapsKey = `${idea.id}|${idea.x}|${idea.z}|${seed}|${mode === "layer" ? layer : ""}`;
  for (const [i, b] of all.entries()) {
    if (!known(b.x, b.z)) {
      if (!snapshot) loading = true;
      else if (snapshot.has(i)) {
        missing.push(b);
        gapsKey += `,${i}?`;
      }
      else have++;
      continue;
    }
    const there = at(b.x, b.y, b.z);
    if (there && there.type === b.type && there.rot === b.rot) have++;
    else {
      missing.push(b);
      gapsKey += there ? `,${i}${there.type}` : `,${i}`;
    }
  }
  const layers = [...new Set(missing.map((b) => b.y))].sort((a, b) => a - b);
  const shown = layer !== null && layers.includes(layer) ? layer : (layers[0] ?? null);
  // a cell holding something else is shown too (the server refuses anything but the blueprint's block there)
  const ghost = mode === "full" ? all.filter((b) => known(b.x, b.z) || snapshot) : mode === "missing" ? missing : mode === "layer" ? missing.filter((b) => b.y === shown) : [];
  const pool = mode === "layer" && shown !== null ? missing.filter((b) => b.y === shown) : missing;
  const next = pickNext(pool, seed);
  if (lastChoices?.key !== gapsKey) lastChoices = { key: gapsKey, choices: choicesOf() };
  return { have, total: all.length, ghost, layers, layer: shown, next, choices: lastChoices.choices, loading };

  function choicesOf(): CommunityBlock[] {
    if (!bp || !next) return [];
    const gaps = new Set(missing.map(cellOf));
    const plan = new Map(all.map((b) => [cellOf(b), b]));
    const land = new Set(bp.island.map((l) => `${l.x + idea.x},${l.z + idea.z}`));
    // what stands: the loaded world, and for the rest the blueprint without its gaps
    const standing = (x: number, y: number, z: number): string | undefined => (known(x, z) ? at(x, y, z)?.type : gaps.has(`${x},${y},${z}`) ? undefined : plan.get(`${x},${y},${z}`)?.type);
    const map = { land: 1, has: (x: number, y: number, z: number) => (y === 0 ? land.has(`${x},${z}`) : standing(x, y, z) !== undefined), typeAt: standing };
    const others = pool.filter((b) => b !== next).map((b) => ({ b, hash: mix(seed, b) })).sort((p, q) => p.b.y - q.b.y || p.hash - q.hash).map((p) => p.b);
    return nextChoices([next, ...others], (b) => b === next || !placementError(map, b.type, b.x, b.y, b.z, b.rot));
  }
}
let lastChoices: { key: string; choices: CommunityBlock[] } | null = null;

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
  shared = null;
};
export const inActiveCommunity = (x: number, z: number): boolean => {
  const bp = active && communityBlueprint(active.id);
  return !!bp && inCommunityArea(bp, active!, x, z);
};

/**
 * D237: every building that everybody shares, as far as this page knows: the land route's list, with the state of the community buildings that the
 * minute's refresh brought since (the list is read once a page). The rule itself is core's (sharedBuildings.ts), the Worker asks the same.
 */
let land: Pick<CommunityLand, "wonders" | "ideas"> = { wonders: [], ideas: [] };
let finished: ReadonlyArray<{ id: string; x: number; z: number }> = [];
let shared: SharedBuilding[] | null = null;
export const setSharedLand = (next: Partial<CommunityLand>): void => {
  land = { wonders: next.wonders ?? [], ideas: next.ideas ?? [] };
  shared = null;
};
export const setFinishedCommunity = (list: ReadonlyArray<{ id: string; x: number; z: number }>): void => {
  finished = list;
  shared = null;
};
function buildings(): SharedBuilding[] {
  if (shared) return shared;
  const ideas = new Map(land.ideas.map((i) => [i.id, i]));
  for (const i of finished) ideas.set(i.id, { id: i.id, x: i.x, z: i.z, status: "done" });
  if (active) ideas.set(active.id, { id: active.id, x: active.x, z: active.z, status: "active" });
  return (shared = [...land.wonders, ...[...ideas.values()].flatMap((i) => communityBuilding(i.id, i, i.status) ?? [])]);
}

/** why the shared buildings refuse a change here; D228: an administrator in admin mode is not asked. `type`: the block to build or the one that stands */
export const restrictionOf = (adminOn: boolean, op: { kind: "build" | "destroy"; x: number; y: number; z: number; type: string; rot?: number }): Restriction | null => (adminOn ? null : sharedRule(buildings(), op));

/** a column that a shared building keeps: no home, plan or sketch goes there */
export const inShared = (x: number, z: number): boolean => buildings().some((b) => placeIn(b, x, z));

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
