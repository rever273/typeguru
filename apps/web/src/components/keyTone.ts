import type { TypingKeyState } from "../api";

// Keep white letters readable across the scale and reserve a distinct green for completion.
const palette = [
  [0, "#d95361"], [35, "#da7040"], [60, "#c78c2a"], [75, "#91a137"],
  [85, "#6da43d"], [99, "#439e51"], [100, "#10b65c"],
] as const;

/** the colour of a letter's progress, from red (0%) to green (100%): the chips over the lesson and the drawn keyboard share it */
export function keyTone(percent: number): string {
  for (let i = 1; i < palette.length; i++) {
    const [end, to] = palette[i]!;
    if (percent > end) continue;
    if (percent === end) return to;
    const [start, from] = palette[i - 1]!;
    return `color-mix(in srgb, ${from}, ${to} ${((percent - start) * 100) / (end - start)}%)`;
  }
  return palette[0][1];
}

/** how far an open letter is to the goal, in percent; 0 for a closed one and for one without a speed yet */
export function keyPercent(key: TypingKeyState, target: number, goal: number): number {
  const readiness = key.goalReadiness ?? ((key.confidence ?? 0) * target) / goal;
  return key.included && key.cpm !== null ? Math.round(Math.max(0, Math.min(1, readiness)) * 100) : 0;
}
