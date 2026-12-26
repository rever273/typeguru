/** The drawn keyboard coloured by the person's own progress in place of the finger zones: the choice (kept in this browser) and the colours. */
import { useSyncExternalStore } from "react";
import type { TypingLanguage } from "@typeguru/contracts";
import type { TypingKeyState } from "../api";
import { keyFor, readKeyboardLayout } from "./keyboardGeometry";
import { keyPercent } from "./keyTone";

const KEY = "tg_keyboard_heat";
const listeners = new Set<() => void>();
let current: boolean | null = null;

function readKeyboardHeat(): boolean {
  if (current !== null) return current;
  try {
    current = localStorage.getItem(KEY) === "1";
  } catch {
    current = false;
  }
  return current;
}

export function setKeyboardHeat(on: boolean): void {
  current = on;
  try {
    localStorage.setItem(KEY, on ? "1" : "0");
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
export const useKeyboardHeat = (): boolean => useSyncExternalStore(subscribe, readKeyboardHeat, () => false);

/** the open letters by the id of their key: the progress in percent, null for one without a speed yet. A key that is not here is not open. */
export type KeyHeat = ReadonlyMap<string, number | null>;

/** the keys of a layout with the speeds they are judged against: a lesson's plan or what the settings page got */
export interface KeysProgress {
  keys: readonly TypingKeyState[];
  targetCpm: number;
  goalCpm: number;
}

/** The colours of a keyboard, or null while there is too little to show: until half of the open letters have a speed. */
export function keyHeatOf({ keys, targetCpm, goalCpm }: KeysProgress, lang: TypingLanguage, layoutId: string = readKeyboardLayout(lang)): KeyHeat | null {
  const open = keys.filter((k) => k.included);
  const timed = open.filter((k) => k.cpm !== null).length;
  if (!timed || timed * 2 < open.length) return null;
  const heat = new Map<string, number | null>();
  const own = new Set<string>();
  for (const k of open) {
    const stroke = keyFor(k.letter, lang, layoutId);
    if (!stroke) continue;
    // a letter reached with AltGr, Shift or a dead key shares the key of another one: the key shows the letter it types by itself
    const alone = stroke.key === k.letter;
    if (own.has(stroke.key) || (heat.has(stroke.key) && !alone)) continue;
    if (alone) own.add(stroke.key);
    heat.set(stroke.key, k.cpm === null ? null : keyPercent(k, targetCpm, goalCpm));
  }
  return heat;
}
