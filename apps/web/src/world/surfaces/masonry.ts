// Painters of surfaces (paint.ts): masonry: bricks, paving, tiles, roofs, marble and carved stone.
import { SIZE, bevel, fill, noise, shade, wash, type Painter } from "./brush";

/** courses of bricks or of bigger stones in mortar */
const courses = (stone: boolean): Painter => (g, c, mortar, r) => {
  fill(g, mortar);
  const h = stone ? 16 : 64 / 6;
  const w = h * 2;
  const gap = stone ? 1.8 : 1.25;
  for (let row = 0; row < (stone ? 4 : 6); row++) {
    for (let col = 0; col < (stone ? 2 : 3); col++) {
      const x = (col + (row % 2) / 2) * w;
      const y = row * h;
      const tone = (r() - 0.5) * 0.15;
      const radius = (stone ? 1.6 : 0.8) + r() * 0.6;
      const tilt = r() * 0.45;
      // Wrap the same piece across the seam, including its colour and facets.
      for (let left = x; left + w > 0; left -= SIZE) {
        g.save();
        g.translate(left, y);
        g.beginPath();
        g.roundRect(gap / 2, gap / 2, w - gap, h - gap, radius);
        g.clip();
        const wash = g.createLinearGradient(0, 0, 0, h);
        wash.addColorStop(0, shade(c, tone + 0.24));
        wash.addColorStop(0.17, shade(c, tone + 0.04));
        wash.addColorStop(0.8, shade(c, tone - 0.025));
        wash.addColorStop(1, shade(c, tone - 0.24));
        g.fillStyle = wash;
        g.fillRect(0, 0, w, h);
        g.fillStyle = stone ? "rgba(46,38,34,0.09)" : "rgba(91,34,18,0.07)";
        g.beginPath();
        g.moveTo(0, h * (0.45 + tilt));
        g.lineTo(w * 0.6, h * 0.68);
        g.lineTo(w, h * (0.7 - tilt));
        g.lineTo(w, h);
        g.lineTo(0, h);
        g.fill();
        g.restore();
      }
    }
  }
};

/**
 * 2026-12-21: paving stones laid in a running bond that look the same turned half a turn (a tile turned 0 or 180 degrees is the same
 * picture, so tiles always line up: only the quarter turns differ). The rows are shifted by a quarter stone so that the middle of the tile
 * is a centre of symmetry (the stone at row r, column k has its twin at row 5 - r, column 1 - k), the tones are shared by twins and the
 * stones are lit all round, not from one side.
 */
const paving: Painter = (g, c, mortar, r) => {
  fill(g, mortar);
  const rows = 6, cols = 3;
  const h = SIZE / rows;
  const w = SIZE / cols;
  const gap = 1.25;
  const tones: number[][] = [];
  for (let row = 0; row < rows; row++) {
    tones.push([]);
    for (let col = 0; col < cols; col++) tones[row]!.push(row < rows / 2 ? (r() - 0.5) * 0.15 : tones[rows - 1 - row]![(((1 - col) % cols) + cols) % cols]!);
  }
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const x = (col + (row % 2) / 2 + 0.25) * w;
      const y = row * h;
      const tone = tones[row]![col]!;
      // Wrap the same piece across the seam, including its colour.
      for (let left = x; left + w > 0; left -= SIZE) {
        g.save();
        g.translate(left, y);
        g.beginPath();
        g.roundRect(gap / 2, gap / 2, w - gap, h - gap, 1);
        g.clip();
        const wash = g.createLinearGradient(0, 0, 0, h);
        wash.addColorStop(0, shade(c, tone + 0.12));
        wash.addColorStop(0.2, shade(c, tone + 0.02));
        wash.addColorStop(0.8, shade(c, tone + 0.02));
        wash.addColorStop(1, shade(c, tone + 0.12));
        g.fillStyle = wash;
        g.fillRect(0, 0, w, h);
        g.restore();
      }
    }
  }
};

const squares = (checker: boolean): Painter => (g, c, a, r) => {
  fill(g, a);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    const tile = checker && (x + y) % 2 ? a : c;
    g.fillStyle = wash(g, shade(tile, (r() - 0.5) * 0.045), 0.1, y * 16, 16);
    g.beginPath();
    g.roundRect(x * 16 + 0.5, y * 16 + 0.5, 15, 15, 1.4);
    g.fill();
  }
};

const roof: Painter = (g, c, a, r) => {
  fill(g, shade(a, -0.2));
  for (let row = 0; row < 6; row++) {
    const y = row * SIZE / 6;
    for (let col = 0; col < 4; col++) {
      g.fillStyle = wash(g, shade(c, (r() - 0.5) * 0.14), 0.2, y, SIZE / 6);
      for (let x = col * 16 + (row % 2 ? 8 : 0); x + 16 > 0; x -= SIZE) {
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + 15, y);
        g.lineTo(x + 15, y + 8);
        g.quadraticCurveTo(x + 7.5, y + 13, x, y + 8);
        g.fill();
      }
    }
  }
};

const marble: Painter = (g, c, a, r) => {
  fill(g, wash(g, c, 0.06));
  g.strokeStyle = a;
  for (let i = 0; i < 4; i++) {
    g.globalAlpha = 0.35 + r() * 0.35;
    g.lineWidth = 0.8 + r() * 1.4;
    g.beginPath();
    const x = i * 22 - 18 + r() * 10;
    g.moveTo(x, 0);
    g.bezierCurveTo(x + 34, 25, x - 4, 36, x + 30, SIZE);
    g.stroke();
    g.lineWidth = 5;
    g.globalAlpha = 0.1;
    g.stroke();
  }
  g.globalAlpha = 1;
  bevel(g, 0.14);
};

const hieroglyph: Painter = (g, c, a, r) => {
  // carved signs in rows (a) on sandstone (c)
  fill(g, wash(g, c, 0.07));
  noise(g, r, c, 160, 0.06);
  g.lineCap = "round";
  // no dark lines between the rows: the relief (a bump map made from this picture) turned them into grooves that looked like gaps
  g.strokeStyle = a;
  g.fillStyle = a;
  g.lineWidth = 1.5;
  for (let row = 0; row < 3; row++)
    for (let col = 0; col < 4; col++) {
      const x = 4 + col * 15;
      const y = 4 + row * 21;
      switch (Math.floor(r() * 5)) {
        case 0: // an eye
          g.beginPath();
          g.ellipse(x + 6, y + 7, 5, 3, 0, 0, Math.PI * 2);
          g.stroke();
          g.fillRect(x + 5, y + 6, 3, 3);
          break;
        case 1: // a bird
          g.fillRect(x + 3, y + 4, 6, 7);
          g.fillRect(x + 8, y + 3, 3, 3);
          g.fillRect(x + 4, y + 11, 1, 3);
          break;
        case 2: // an ankh
          g.beginPath();
          g.ellipse(x + 6, y + 4, 2.5, 3, 0, 0, Math.PI * 2);
          g.stroke();
          g.fillRect(x + 5, y + 7, 2, 8);
          g.fillRect(x + 2, y + 9, 8, 2);
          break;
        case 3: // waves
          for (const d of [3, 8]) {
            g.beginPath();
            g.moveTo(x, y + d + 2);
            for (let k = 0; k <= 12; k += 3) g.lineTo(x + k, y + d + (k % 6 ? 0 : 3));
            g.stroke();
          }
          break;
        default: // a sun
          g.beginPath();
          g.arc(x + 6, y + 7, 4, 0, Math.PI * 2);
          g.fill();
      }
    }
};

export const masonryPainters = {
  bricks: courses(false),
  stoneBricks: courses(true),
  paving,
  tiles: squares(false),
  checker: squares(true),
  roof,
  marble,
  hieroglyph,
} satisfies Record<string, Painter>;
