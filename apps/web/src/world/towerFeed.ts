import type { WorldTower } from "@typeguru/contracts";
import { TOWER } from "@typeguru/core";
import { fetchWorldTower } from "../api";

/**
 * TG_013 stage 11: one shared, cached read of the tower figures. Concurrent callers share a single request, a result is reused for
 * TOWER.refreshMs, a hidden tab never polls, and the last good data is kept across failures but reported as stale after TOWER.staleMs.
 */
let data: WorldTower | null = null;
let at = 0;
let pending: Promise<void> | null = null;

export function towerSnapshot(now = Date.now()): { data: WorldTower | null; stale: boolean } {
  return { data, stale: data !== null && now - at > TOWER.staleMs };
}

export function refreshTower(now = Date.now()): Promise<void> {
  if (pending) return pending;
  if (data && now - at < TOWER.refreshMs) return Promise.resolve();
  if (typeof document !== "undefined" && document.hidden && data) return Promise.resolve();
  pending = fetchWorldTower()
    .then((r) => {
      data = r;
      at = Date.now();
    })
    .catch(() => {})
    .finally(() => {
      pending = null;
    });
  return pending;
}
