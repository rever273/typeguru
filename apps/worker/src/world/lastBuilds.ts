/** "Latest builds" (`GET /world/last-build`): the newest places where people build, each a building of its own. */
import type { WorldLastBuild } from "@typeguru/contracts";
import type { Store } from "../store.js";

type Place = { x: number; z: number };

export const LAST_BUILDS = {
  places: 3,
  /** a block at most this far (cells, either way) from a block of a building belongs to it */
  gap: 12,
  /** two places are at least this far apart, or the camera would show the same view twice */
  apart: 32,
  /** the newest hand-built blocks looked at; the second, larger number only when the first gives too few places */
  looks: [400, 4000],
  /** of a building the newest blocks are asked whether they stand among others, and so many of the newest buildings */
  tries: 4,
  buildings: 15,
  /** half the width of the square round a block, and the hand-built blocks it must hold (itself included): a block stuck in the ground alone never counts */
  reach: 3,
  together: 5,
} as const;

/**
 * Blocks, the newest first, as buildings, the newest first. A block goes to the building it stands by, or begins one; older blocks between two
 * buildings do not join them. So a long wall is one building and a town of old houses does not swallow the new ones.
 */
export function buildingsOf<P extends Place>(blocks: readonly P[], gap: number = LAST_BUILDS.gap): P[][] {
  const buildings: P[][] = [];
  // squares of gap x gap: only the nine round a block can hold a near one
  const squares = new Map<string, Array<{ x: number; z: number; building: number }>>();
  const square = (v: number) => Math.floor(v / gap);
  for (const b of blocks) {
    const sx = square(b.x), sz = square(b.z);
    let building = -1;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const o of squares.get(`${sx + i}:${sz + j}`) ?? []) {
      if ((building < 0 || o.building < building) && Math.abs(o.x - b.x) <= gap && Math.abs(o.z - b.z) <= gap) building = o.building;
    }
    if (building < 0) building = buildings.push([]) - 1;
    buildings[building]!.push(b);
    const key = `${sx}:${sz}`;
    const here = squares.get(key);
    if (!here) squares.set(key, [{ x: b.x, z: b.z, building }]);
    else if (!here.some((o) => o.x === b.x && o.z === b.z)) here.push({ x: b.x, z: b.z, building });
  }
  return buildings;
}

/** the first places that are far enough from the ones before them */
export function placesApart(places: readonly Place[], apart: number = LAST_BUILDS.apart, most: number = LAST_BUILDS.places): Place[] {
  const chosen: Place[] = [];
  for (const { x, z } of places) if (chosen.length < most && chosen.every((c) => Math.max(Math.abs(c.x - x), Math.abs(c.z - z)) >= apart)) chosen.push({ x, z });
  return chosen;
}

/** the newest hand builds by their partial index (0043), the block of each by its id: a block that was taken away is left out */
const NEWEST_SQL = `SELECT b.id, b.x, b.z FROM (SELECT id FROM world_actions WHERE kind = 'build' AND community = 0 ORDER BY id DESC LIMIT ?1) c
  CROSS JOIN world_blocks b ON b.id = c.id ORDER BY c.id DESC`;
const columns = Array.from({ length: 2 * LAST_BUILDS.reach + 1 }, (_, i) => `b.x + ${i - LAST_BUILDS.reach}`).join(", ");
/** which of these blocks stand among others placed by people: the square round each by the cell index (7 columns of 7), stopped at the fifth */
const AMONG_SQL = `SELECT b.id FROM json_each(?1) k CROSS JOIN world_blocks b ON b.id = k.value
  WHERE (SELECT COUNT(*) FROM (SELECT 1 FROM world_blocks o JOIN world_actions h ON h.id = o.id AND h.kind = 'build' AND h.community = 0
    WHERE o.x IN (${columns}) AND o.z BETWEEN b.z - ${LAST_BUILDS.reach} AND b.z + ${LAST_BUILDS.reach} LIMIT ${LAST_BUILDS.together})) >= ${LAST_BUILDS.together}`;

export async function lastBuilds(s: Store): Promise<WorldLastBuild> {
  let places: Place[] = [];
  for (const look of LAST_BUILDS.looks) {
    const found = (await s.batch([s.prepare(NEWEST_SQL, look)]))[0]!.results.map((r) => ({ id: Number(r.id), x: Number(r.x), z: Number(r.z) }));
    const asked = buildingsOf(found).slice(0, LAST_BUILDS.buildings).map((building) => building.slice(0, LAST_BUILDS.tries));
    if (asked.length === 0) break;
    const among = new Set((await s.batch([s.prepare(AMONG_SQL, JSON.stringify(asked.flat().map((b) => b.id)))]))[0]!.results.map((r) => Number(r.id)));
    places = placesApart(asked.flatMap((building) => building.find((b) => among.has(b.id)) ?? []));
    if (places.length === LAST_BUILDS.places) break;
  }
  const [newest, ...others] = places;
  return newest ? { ...newest, others } : null;
}
