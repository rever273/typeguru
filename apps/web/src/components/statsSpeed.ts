import type { SpeedUnit } from "./KeyMeters";

const STATS_UNIT_KEY = "tg_stats_speed_unit";
export const readStatsUnit = (): SpeedUnit => { try { return localStorage.getItem(STATS_UNIT_KEY) === "cpm" ? "cpm" : "wpm"; } catch { return "wpm"; } };
export const saveStatsUnit = (unit: SpeedUnit): void => { try { localStorage.setItem(STATS_UNIT_KEY, unit); } catch { /* unavailable */ } };
/** Keep chart geometry and labels in the selected unit; stored figures remain in CPM. */
export const speedValue = (cpm: number, unit: SpeedUnit): number => unit === "wpm" ? cpm / 5 : cpm;
