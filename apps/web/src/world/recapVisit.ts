import { RECAP } from "@typeguru/core";

/**
 * TG_013 stage 8: the viewer's last visit, kept only in this browser (one entry per viewer: the opaque owner tag, so another account on the
 * same browser has its own), never on the server. The previous visit is frozen when the world opens; the new one is written only once the
 * recap is settled (shown, skipped, empty or not needed), so a failed request leaves the old visit for the next time instead of losing it.
 */
export interface Visit {
  at: number;
  rev: number;
}
const PREFIX = "tg_world_visit:";

export function readVisit(viewer: string): Visit | null {
  try {
    const v = JSON.parse(localStorage.getItem(PREFIX + viewer) ?? "null") as Visit | null;
    return v && Number.isSafeInteger(v.at) && Number.isSafeInteger(v.rev) && v.rev >= 0 ? v : null;
  } catch {
    return null;
  }
}
export function saveVisit(viewer: string, v: Visit): void {
  try {
    localStorage.setItem(PREFIX + viewer, JSON.stringify(v));
  } catch {
    /* unavailable */
  }
}
/** a recap is asked for only after a real absence: never on a first visit, and only for a revision the world has moved past */
export const recapDue = (prev: Visit | null, now: number, revision: number): boolean => !!prev && now - prev.at > RECAP.awayMs && revision > prev.rev;
