import type { CSSProperties } from "react";

/** a key fills from the bottom with its current speed against the goal; the colour goes from red (half the goal) to green (the goal) */
export function keyFillStyle(c: number | null): CSSProperties {
  const v = c ?? 0;
  return { "--fill": `${Math.round(Math.min(1, Math.max(0, v)) * 100)}%`, "--hue": Math.round(Math.min(1, Math.max(0, (v - 0.5) / 0.5)) * 120) } as CSSProperties;
}

