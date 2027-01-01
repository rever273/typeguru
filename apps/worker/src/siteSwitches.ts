import type { Store } from "./store.js";

/**
 * Switches of the whole site that an administrator turns in Settings (migration 0073, D276). A switch without a row is off.
 */
type SiteSwitch = "game_banner";

/** one row when the switch is on, none when it is off */
export const switchStatement = (s: Store, name: SiteSwitch): D1PreparedStatement => s.prepare("SELECT 1 AS yes FROM site_switches WHERE name = ?1 AND is_on = 1", name);

/** the banner is for people who have finished at least this many lessons, whatever the language (owner, D276) */
const GAME_BANNER_LESSONS = 3;

/** one row when this owner gets the banner of the game: it is switched on and the owner, guest or account, has finished enough lessons */
export const gameBannerStatement = (s: Store, owner: string): D1PreparedStatement =>
  s.prepare(
    `SELECT 1 AS yes FROM site_switches WHERE name = 'game_banner' AND is_on = 1
       AND (SELECT COUNT(*) FROM (SELECT 1 FROM key_lessons WHERE owner_id = ?1 AND status = 'completed' LIMIT ${GAME_BANNER_LESSONS})) >= ${GAME_BANNER_LESSONS}`,
    owner,
  );

export const turnSwitchStatement = (s: Store, name: SiteSwitch, on: boolean, nowIso: string): D1PreparedStatement =>
  s.prepare("INSERT INTO site_switches(name, is_on, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(name) DO UPDATE SET is_on = excluded.is_on, updated_at = excluded.updated_at", name, on ? 1 : 0, nowIso);
