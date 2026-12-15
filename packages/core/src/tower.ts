/**
 * TG_013 stage 11: the typing tower's fixed footprint and the read-only site search. The tower is a fixture of the world, never player
 * construction; its site is chosen from the world as it is when it is first needed (the Worker revalidates in the database), with no guessed
 * coordinates. The search only ever proposes open sea with a wide margin; it never clears or moves anything.
 */
export const TOWER = {
  /** the footprint in cells (x by z); the prototype's base */
  w: 5,
  d: 7,
  /** cells kept free of any block, home plot or monument zone around the footprint (also what keeps it clear of the camera's view of builds) */
  margin: 12,
  /** the ring around the footprint where nobody builds */
  ring: 1,
  /** candidate spacing of the search, in cells */
  step: 8,
  /** the search gives up beyond this many rings from its anchor */
  maxRings: 60,
  /** a data older than this is shown as unavailable */
  staleMs: 15 * 60_000,
  /** the display refreshes at most this often */
  refreshMs: 60_000,
} as const;

export interface TowerSite {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export const towerFootprint = (x0: number, z0: number): TowerSite => ({ x0, z0, x1: x0 + TOWER.w - 1, z1: z0 + TOWER.d - 1 });

/** the rectangle that must be free of everything for a footprint (the footprint plus the margin) */
export const towerClearance = (s: TowerSite): TowerSite => ({ x0: s.x0 - TOWER.margin, z0: s.z0 - TOWER.margin, x1: s.x1 + TOWER.margin, z1: s.z1 + TOWER.margin });

/**
 * The nearest valid site to `anchor`: square rings of candidates, nearest first. `blocked(clearance)` says whether anything stands in a
 * rectangle (blocks, plots, monument zones, the edge of the world). A pure function of the world it is given.
 */
export function pickTowerSite(anchor: readonly [number, number], blocked: (clearance: TowerSite) => boolean): TowerSite | null {
  const ax = Math.round(anchor[0]);
  const az = Math.round(anchor[1]);
  for (let ring = 0; ring <= TOWER.maxRings; ring++) {
    const r = ring * TOWER.step;
    const candidates: Array<[number, number]> = [];
    if (ring === 0) candidates.push([0, 0]);
    else {
      for (let i = -ring; i <= ring; i++) {
        candidates.push([i * TOWER.step, -r], [i * TOWER.step, r]);
        if (i > -ring && i < ring) candidates.push([-r, i * TOWER.step], [r, i * TOWER.step]);
      }
    }
    candidates.sort((p, q) => Math.hypot(p[0], p[1]) - Math.hypot(q[0], q[1]) || p[0] - q[0] || p[1] - q[1]);
    for (const [dx, dz] of candidates) {
      const site = towerFootprint(ax + dx - Math.floor(TOWER.w / 2), az + dz - Math.floor(TOWER.d / 2));
      if (!blocked(towerClearance(site))) return site;
    }
  }
  return null;
}

/** the metrics the tower rotates through, in order */
export const TOWER_METRICS = ["charsToday", "charsTotal", "lessonsToday"] as const;
export type TowerMetric = (typeof TOWER_METRICS)[number];
