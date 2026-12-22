/** A hidden extra: a click on a drawn hand changes how all of them look. Kept in this browser. */
import { useSyncExternalStore } from "react";

/** the plain hands and the ones built of blocks; a click goes from one to the other (a look that is gone counts as the plain one) */
export const HAND_SKINS = ["plain", "voxel"] as const;
export type HandSkin = (typeof HAND_SKINS)[number];

const KEY = "tg_hand_skin";
const listeners = new Set<() => void>();
let current: HandSkin | null = null;

export function readHandSkin(): HandSkin {
  if (current) return current;
  try {
    current = HAND_SKINS.find((s) => s === localStorage.getItem(KEY)) ?? "plain";
  } catch {
    current = "plain";
  }
  return current;
}

export function nextHandSkin(): void {
  current = HAND_SKINS[(HAND_SKINS.indexOf(readHandSkin()) + 1) % HAND_SKINS.length]!;
  try {
    localStorage.setItem(KEY, current);
  } catch {
    /* unavailable: for this visit only */
  }
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
export const useHandSkin = (): HandSkin => useSyncExternalStore(subscribe, readHandSkin, () => "plain" as const);
