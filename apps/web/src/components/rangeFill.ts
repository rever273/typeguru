import type { CSSProperties } from "react";

/** the style of a slider: how much of its scale is passed (0-1), which the styles fill with colour */
export function rangeFill(value: number, min: number, max: number): CSSProperties {
  const share = max > min ? (value - min) / (max - min) : 0;
  return { "--fill": Math.min(1, Math.max(0, share)) } as CSSProperties;
}
