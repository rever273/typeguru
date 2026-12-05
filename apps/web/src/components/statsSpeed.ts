import type { SpeedUnit } from "./KeyMeters";

/** Keep chart geometry and labels in the selected unit; stored figures remain in CPM. */
export const speedValue = (cpm: number, unit: SpeedUnit): number => unit === "wpm" ? cpm / 5 : cpm;
