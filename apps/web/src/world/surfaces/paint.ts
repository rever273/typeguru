// Every pattern of a surface and its painter (one file per theme).
import type { Face } from "@typeguru/core";
import { SIZE, fill, shade, tiled, type Ctx, type Painter, type Random } from "./brush";
import { decorPainters } from "./decor";
import { glowPainters } from "./glow";
import { groundPainters } from "./ground";
import { masonryPainters } from "./masonry";
import { woodPainters } from "./wood";

const PAINTERS: Record<Face["p"], Painter> = { ...groundPainters, ...masonryPainters, ...woodPainters, ...decorPainters, ...glowPainters };

export function paintSurface(g: Ctx, face: Face, r: Random): void {
  PAINTERS[face.p](g, face.c, face.a ?? shade(face.c, -0.2), r, face.a);
}

/** soft ripples, tiled */
export function paintWater(g: Ctx, random: Random): void {
  fill(g, "#389ec6");
  // Encode both broad troughs and fine sunlit crests in the same drifting tile.
  for (let i = 0; i < 66; i++) {
    const x = random() * SIZE;
    const y = random() * SIZE;
    const crest = i >= 30;
    const w = crest ? 1 + random() * 3 : 4 + random() * 6;
    const h = crest ? 0.35 + random() * 0.5 : 1 + random() * 1.6;
    g.fillStyle = crest ? (i % 4 ? "rgba(193,249,255,0.29)" : "rgba(247,255,247,0.6)")
      : (i % 2 ? "rgba(12,78,143,0.12)" : "rgba(94,215,214,0.18)");
    tiled(g, x, y, Math.max(w, 2), () => {
      g.beginPath();
      g.moveTo(x - w, y);
      g.quadraticCurveTo(x, y - h, x + w, y);
      g.lineTo(x + w * 0.25, y + h);
      g.fill();
      if (crest && i % 4 === 0) {
        g.beginPath();
        g.moveTo(x - w * 0.5, y + 1.4);
        g.lineTo(x + w * 0.65, y + 1.4);
        g.lineTo(x, y + 1.95);
        g.fill();
      }
    });
  }
}
