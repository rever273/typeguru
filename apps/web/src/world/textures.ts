import * as THREE from "three";
import { growBlocks } from "./growth";
import { LayerRoom } from "./layerRoom";
import { BLOCK_TYPES } from "@typeguru/core";
import type { Face } from "@typeguru/core";
import { cloudShader, mergedColour, mergedLight, mergedVertex, motionShader, WINDOW_LIGHT, WINDOW_LIT, worldMotion, worldTime, type Motion } from "./sky";

/**
 * Procedural surfaces of TypeWorld: every material is drawn once on a 64×64 grid from its pattern and two colours, with a seed taken
 * from the colours, so the same block looks the same everywhere and nothing is downloaded. Textures and materials are cached and shared
 * by every block of the same surface; `disposeTextures` frees them when the page closes.
 */

const SIZE = 64;
const FIELD_SPAN = 4;
type Ctx = CanvasRenderingContext2D;

const rgb = (hex: string): [number, number, number] => {
  if (hex.startsWith("rgb(")) {
    const [r = 0, g = 0, b = 0] = hex.slice(4, -1).split(",").map(Number);
    return [r, g, b];
  }
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
};
/** lighter (amount > 0) or darker (< 0) */
const shade = (hex: string, amount: number): string => {
  const [r, g, b] = rgb(hex).map((c) => Math.round(Math.max(0, Math.min(255, amount >= 0 ? c + (255 - c) * amount : c * (1 + amount)))));
  return `rgb(${r},${g},${b})`;
};

const rngOf = (key: string): (() => number) => {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return () => {
    h += 0x6d2b79f5;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** while the relief of a surface is drawn: no bevel (see bumpTexture) */
let flat = false;
/** a soft raised edge: the toy look of a block */
function bevel(g: Ctx, strength = 0.12): void {
  if (flat) return;
  g.fillStyle = `rgba(255,255,255,${strength})`;
  g.fillRect(0, 0, SIZE, 2);
  g.fillRect(0, 0, 2, SIZE);
  g.fillStyle = `rgba(0,0,0,${strength * 1.4})`;
  g.fillRect(0, SIZE - 2, SIZE, 2);
  g.fillRect(SIZE - 2, 0, 2, SIZE);
}
function wash(g: Ctx, c: string, strength: number, y = 0, height = SIZE): CanvasGradient {
  const grad = g.createLinearGradient(0, y, 0, y + height);
  grad.addColorStop(0, shade(c, strength));
  grad.addColorStop(0.38, c);
  grad.addColorStop(1, shade(c, -strength));
  return grad;
}

/** Repeat a motif crossing a tile boundary, including the diagonally opposite corner. */
function tiled(g: Ctx, x: number, y: number, radius: number, draw: () => void): void {
  draw();
  const dx = x < radius ? SIZE : x + radius > SIZE ? -SIZE : 0;
  const dy = y < radius ? SIZE : y + radius > SIZE ? -SIZE : 0;
  if (!dx && !dy) return;
  g.save();
  g.translate(dx, 0);
  if (dx) draw();
  g.translate(0, dy);
  if (dy) draw();
  if (dx && dy) {
    g.translate(-dx, 0);
    draw();
  }
  g.restore();
}

function flecks(g: Ctx, r: () => number, count: number, colour: () => string, scale: number): void {
  for (let i = 0; i < count; i++) {
    const w = (0.4 + r()) * scale;
    g.fillStyle = colour();
    const x = r() * SIZE;
    const y = r() * SIZE;
    const tilt = r() - 0.5;
    tiled(g, x, y, w, () => {
      g.beginPath();
      g.ellipse(x, y, w, w * 0.55, tilt, 0, Math.PI * 2);
      g.fill();
    });
  }
}

function noise(g: Ctx, r: () => number, c: string, n: number, amount: number): void {
  flecks(g, r, n, () => shade(c, (r() - 0.5) * 2 * amount), 1.1);
}

const fill = (g: Ctx, c: string | CanvasGradient) => {
  g.fillStyle = c;
  g.fillRect(0, 0, SIZE, SIZE);
};
/** Two curved strokes meet at a tip. Also used for narrow blades and straw. */
function leaf(g: Ctx, x: number, y: number, dx: number, dy: number, width: number): void {
  g.beginPath();
  g.moveTo(x, y);
  g.quadraticCurveTo(x + dx / 2 - width, y + dy * 0.35, x + dx, y + dy);
  g.quadraticCurveTo(x + dx / 2 + width, y + dy * 0.65, x, y);
  g.fill();
}

function masonry(g: Ctx, r: () => number, c: string, mortar: string, stone: boolean): void {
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
}

/**
 * 2026-12-21: paving stones laid in a running bond that look the same turned half a turn (a tile turned 0 or 180 degrees is the same
 * picture, so tiles always line up: only the quarter turns differ). The rows are shifted by a quarter stone so that the middle of the tile
 * is a centre of symmetry (the stone at row r, column k has its twin at row 5 - r, column 1 - k), the tones are shared by twins and the
 * stones are lit all round, not from one side.
 */
function pavers(g: Ctx, r: () => number, c: string, mortar: string): void {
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
}

function draw(g: Ctx, face: Face, r: () => number): void {
  const c = face.c;
  const a = face.a ?? shade(c, -0.2);
  switch (face.p) {
    case "plain":
      fill(g, wash(g, c, 0.045));
      bevel(g, 0.07);
      return;
    case "earth": {
      fill(g, c);
      // Simplified land masses in the globe's longitude/latitude coordinates.
      g.fillStyle = a;
      for (const outline of [
        "M1 13 L11 9 19 14 15 23 11 24 15 32 9 27 6 18 Z",
        "M14 30 L19 31 24 36 17 51 15 44 16 39 12 35 Z",
        "M20 8 L26 7 23 17 19 13 Z",
        "M29 22 L34 12 44 14 47 10 63 14 56 20 53 29 48 27 46 33 41 24 36 21 Z",
        "M30 23 L36 23 41 32 36 45 33 40 32 34 28 32 27 28 Z",
        "M51 38 L56 35 59 42 57 46 54 43 50 44 Z",
      ]) g.fill(new Path2D(outline));
      g.fillStyle = "#e2f3ed";
      g.fillRect(0, 0, SIZE, 5);
      g.fillRect(0, 56, SIZE, 8);
      return;
    }
    case "noise":
    case "speckle":
    case "dirt":
    case "plaster": {
      const coarse = face.p === "dirt" || face.p === "speckle";
      fill(g, c);
      flecks(g, r, 38, () => shade(c, (r() - 0.5) * (coarse ? 0.17 : 0.055)), coarse ? 5 : 3);
      if (face.p !== "plaster") flecks(g, r, coarse ? 72 : 24, () => a, coarse ? 1.7 : 0.8);
      noise(g, r, c, 110, coarse ? 0.12 : 0.045);
      return;
    }
    case "grass":
    case "grassSide": {
      const side = face.p === "grassSide";
      const green = side ? a : c;
      if (side) {
        draw(g, { p: "dirt", c }, r);
        g.beginPath();
        g.moveTo(0, 0);
        g.lineTo(0, 15);
        for (let x = 0; x < SIZE; x += 8) g.quadraticCurveTo(x + 4, 16 + r() * 10, x + 8, 15);
        g.lineTo(SIZE, 0);
        g.save();
        g.clip();
      }
      fill(g, side ? wash(g, green, 0.19, 0, 19) : green);
      const flowers = !side && a === "#f3dd55";
      for (let i = 0; i < (side ? 23 : 76); i++) {
        const x = r() * SIZE;
        const y = r() * (side ? 18 : SIZE) + 2;
        g.fillStyle = shade(side || flowers || r() < 0.6 ? green : a, (r() - 0.5) * 0.26);
        for (let k = -1; k <= 1; k++) leaf(g, x + k, y, k * 2 + 1, -3 - r() * 4, 1.5);
      }
      if (side) g.restore();
      if (flowers) flecks(g, r, 16, () => a, 2);
      return;
    }
    case "snow":
    case "sand":
    case "layers": {
      const strata = face.p === "layers";
      fill(g, c);
      for (let y = 4; y < SIZE; y += strata ? 8 : 14) {
        const bend = (r() - 0.5) * 12;
        g.beginPath();
        g.moveTo(0, y);
        g.bezierCurveTo(18, y + bend, 46, y - bend, SIZE, y);
        g.lineTo(SIZE, y + 9);
        g.lineTo(0, y + 9);
        const band = g.createLinearGradient(0, y - 2, 0, y + 8);
        band.addColorStop(0, a);
        band.addColorStop(1, c);
        g.fillStyle = band;
        g.fill();
      }
      noise(g, r, c, face.p === "sand" ? 145 : 38, 0.08);
      return;
    }
    case "rockfield":
    case "stone":
    case "gravel": {
      const span = face.p === "rockfield" ? FIELD_SPAN : 1;
      const rock = face.p !== "gravel";
      fill(g, rock ? c : shade(c, -0.14));
      for (let i = 0; i < (rock ? 24 : 98) * span * span; i++) {
        const x = r() * SIZE;
        const y = r() * SIZE;
        const w = (0.4 + r()) * (rock ? 7 : 4) / span;
        const h = w * (0.5 + r() * 0.5);
        const tone = shade(r() < 0.5 ? a : c, (r() - 0.5) * (rock ? 0.11 : 0.24));
        tiled(g, x, y, w, () => {
          g.fillStyle = wash(g, tone, rock ? 0.055 : 0.14, y - h, h * 2);
          g.beginPath();
          g.moveTo(x - w, y);
          g.lineTo(x - w * 0.35, y - h);
          g.lineTo(x + w * 0.7, y - h * 0.6);
          g.lineTo(x + w, y + h * 0.42);
          g.lineTo(x, y + h);
          g.lineTo(x - w * 0.9, y + h * 0.5);
          g.fill();
        });
      }
      return;
    }
    case "cobble": {
      fill(g, shade(c, -0.23));
      for (let y = 0; y < SIZE; y += 16) {
        for (let x = 0; x < SIZE; x += 16) {
          const start = x + ((y / 16) % 2) * 8;
          const tone = shade(r() < 0.16 ? a : c, (r() - 0.5) * 0.15);
          const radius = 3 + r() * 5;
          g.fillStyle = wash(g, tone, 0.16, y, 16);
          for (let left = start; left + 16 > 0; left -= SIZE) {
            g.beginPath();
            g.roundRect(left + 0.65, y + 0.65, 14.7, 14.7, [radius, radius / 2, radius, radius]);
            g.fill();
          }
        }
      }
      return;
    }
    case "bricks":
    case "stoneBricks":
      masonry(g, r, c, a, face.p === "stoneBricks");
      return;
    case "planks":
      for (let i = 0; i < 4; i++) {
        const y = i * 16;
        const tone = (r() - 0.5) * 0.15;
        const wash = g.createLinearGradient(0, y, 0, y + 16);
        wash.addColorStop(0, shade(c, tone + 0.22));
        wash.addColorStop(0.12, shade(c, tone + 0.04));
        wash.addColorStop(0.85, shade(c, tone - 0.04));
        wash.addColorStop(1, shade(c, tone - 0.2));
        g.fillStyle = wash;
        g.fillRect(0, y, SIZE, 16);
        const cut = (i % 2 ? 42 : 13) + r() * 9;
        const knot = i === 1;
        const centre = (cut + 28 + r() * 8) % SIZE;
        g.save();
        g.translate(centre, y + 8);
        // Nested curves bend around a knot and flatten at the tile edges.
        for (const offset of [-6, -3, -1, 1, 3, 6]) {
          const bend = knot ? offset + Math.sign(offset) * (6 - Math.abs(offset)) * 0.55 : offset + Math.sin(i * 2 + offset / 6);
          g.beginPath();
          g.moveTo(-centre, offset);
          g.bezierCurveTo(-9, offset, -8, bend, 0, bend);
          g.bezierCurveTo(8, bend, 9, offset, SIZE - centre, offset);
          g.strokeStyle = Math.abs(offset) === 3 ? "rgba(255,244,195,0.18)" : "rgba(74,34,8,0.16)";
          g.lineWidth = 0.5 + r() * 0.7;
          g.stroke();
        }
        if (knot) {
          g.fillStyle = shade(a, -0.08);
          g.beginPath();
          g.ellipse(0, 0, 3 + r() * 3, 1.45, 0, 0, Math.PI * 2);
          g.fill();
        }
        g.restore();
        g.fillStyle = shade(a, -0.22);
        g.fillRect(0, y + 15, SIZE, 1);
        g.fillRect(cut, y, 1, 16);
      }
      return;
    case "crate": {
      // D162: a crate: boards across with dark gaps, a frame round the edge and a diagonal brace (a), nailed at the corners
      draw(g, { ...face, p: "planks" }, r);
      g.save();
      g.strokeStyle = shade(a, -0.3);
      g.lineWidth = 11;
      g.beginPath();
      g.moveTo(6, SIZE - 6);
      g.lineTo(SIZE - 6, 6);
      g.stroke();
      g.strokeStyle = a;
      g.lineWidth = 8;
      g.stroke();
      g.restore();
      const bar = (x: number, y: number, w: number, h: number) => {
        g.fillStyle = a;
        g.fillRect(x, y, w, h);
        g.fillStyle = "rgba(255,255,255,0.18)";
        g.fillRect(x, y, w, 1.5);
        g.fillStyle = "rgba(0,0,0,0.3)";
        g.fillRect(x, y + h - 1.5, w, 1.5);
      };
      bar(0, 0, SIZE, 9);
      bar(0, SIZE - 9, SIZE, 9);
      bar(0, 0, 9, SIZE);
      bar(SIZE - 9, 0, 9, SIZE);
      g.fillStyle = shade(a, -0.55);
      for (const [x, y] of [[4.5, 4.5], [SIZE - 4.5, 4.5], [4.5, SIZE - 4.5], [SIZE - 4.5, SIZE - 4.5]]) {
        g.beginPath();
        g.arc(x!, y!, 1.4, 0, Math.PI * 2);
        g.fill();
      }
      return;
    }
    case "bark": {
      const birch = rgb(c)[0] > 200;
      fill(g, c);
      for (let x = 3; x < SIZE; x += 7) {
        g.fillStyle = shade(c, (r() - 0.5) * 0.22);
        leaf(g, x, 0, r() * 6 - 3, SIZE, 5);
      }
      for (let i = 0; i < 20; i++) {
        g.fillStyle = a;
        const x = r() * SIZE;
        const y = r() * SIZE;
        if (birch) {
          g.beginPath();
          g.ellipse(x, y, 2 + r() * 6, 0.5 + r(), -0.08, 0, Math.PI * 2);
          g.fill();
        }
        else leaf(g, x, y, r() * 4 - 2, 9 + r() * 30, 1 + r() * 3);
      }
      return;
    }
    case "rings": {
      fill(g, shade(a, -0.3));
      g.fillStyle = wash(g, c, 0.09);
      g.beginPath();
      g.roundRect(3, 3, 58, 58, 15);
      g.fill();
      g.strokeStyle = a;
      for (let k = 1; k <= 7; k++) {
        g.lineWidth = 0.7 + r() * 1.4;
        g.beginPath();
        g.ellipse(30 + k * 0.3, 34 - k * 0.3, k * 3.9, k * 3.45, 0.35, 0, Math.PI * 2);
        g.stroke();
      }
      return;
    }
    case "panel":
      fill(g, wash(g, c, 0.08));
      g.fillStyle = wash(g, c, -0.1, 5, 54);
      g.fillRect(5, 5, 54, 54);
      g.strokeStyle = a;
      g.lineWidth = 2;
      g.strokeRect(5, 5, SIZE - 10, SIZE - 10);
      bevel(g, 0.08);
      return;
    case "tiles":
    case "checker":
      fill(g, a);
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
        const tile = face.p === "checker" && (x + y) % 2 ? a : c;
        g.fillStyle = wash(g, shade(tile, (r() - 0.5) * 0.045), 0.1, y * 16, 16);
        g.beginPath();
        g.roundRect(x * 16 + 0.5, y * 16 + 0.5, 15, 15, 1.4);
        g.fill();
      }
      return;
    case "paving":
      pavers(g, r, c, a);
      return;
    case "fabric":
      // Broad folds follow the warp. Keep the fine weave out of the relief map.
      for (let x = 0; x < SIZE; x += 8) {
        const colour = x % 16 ? a : c;
        const fold = g.createLinearGradient(x, 0, x + 8, 0);
        fold.addColorStop(0, shade(colour, -0.14));
        fold.addColorStop(0.32, shade(colour, 0.09));
        fold.addColorStop(0.8, colour);
        fold.addColorStop(1, shade(colour, -0.09));
        g.fillStyle = fold;
        g.fillRect(x, 0, 8, SIZE);
      }
      if (!flat) {
        for (let i = 0; i < SIZE; i += 2) {
          g.fillStyle = "rgba(80,53,34,0.07)";
          g.fillRect(0, i, SIZE, 0.5);
          g.fillStyle = "rgba(255,255,255,0.12)";
          g.fillRect(i, 0, 0.5, SIZE);
        }
      }
      return;
    case "asphalt":
    case "line":
    case "zebra":
      fill(g, c);
      noise(g, r, c, 360, 0.12);
      g.fillStyle = wash(g, a, 0.055);
      if (face.p === "zebra") {
        for (let x = 4; x < SIZE; x += 16) g.fillRect(x, 0, 8, SIZE);
      } else if (face.p === "line") {
        for (const y of [4, 36]) {
          g.beginPath();
          g.roundRect(29, y, 6, 24, 0.8);
          g.fill();
        }
      }
      return;
    case "roof":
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
      return;
    case "metal": {
      const sheen = g.createLinearGradient(0, 0, SIZE, 22);
      sheen.addColorStop(0, a);
      sheen.addColorStop(0.27, c);
      sheen.addColorStop(0.43, shade(c, 0.34));
      sheen.addColorStop(0.64, c);
      sheen.addColorStop(1, a);
      fill(g, sheen);
      bevel(g, 0.08);
      return;
    }
    case "marble":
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
      return;
    case "glass":
      fill(g, wash(g, c, 0.17));
      g.fillStyle = "rgba(255,255,255,0.35)";
      g.beginPath();
      g.moveTo(8, SIZE);
      g.lineTo(30, 0);
      g.lineTo(40, 0);
      g.lineTo(18, SIZE);
      g.fill();
      g.strokeStyle = shade(face.a ?? "#ffffff", 0);
      g.lineWidth = 2.5;
      g.strokeRect(2, 2, SIZE - 4, SIZE - 4);
      return;
    case "window": {
      fill(g, c);
      const glass = face.a ?? "#8fcbe6";
      for (const [x, y] of [[9, 9], [34, 9], [9, 34], [34, 34]] as const) {
        const grad = g.createLinearGradient(x, y, x + 21, y + 21);
        grad.addColorStop(0, shade(glass, -0.16));
        grad.addColorStop(0.18, shade(glass, 0.35));
        grad.addColorStop(0.46, shade(glass, 0.18));
        grad.addColorStop(0.47, glass);
        grad.addColorStop(1, shade(glass, -0.2));
        g.fillStyle = grad;
        g.fillRect(x, y, 21, 21);
      }
      g.fillStyle = shade(c, -0.25);
      g.fillRect(6, 56, 52, 3);
      bevel(g, 0.12);
      return;
    }
    case "door":
      fill(g, wash(g, c, 0.1));
      for (const y of [8, 34]) {
        g.fillStyle = wash(g, c, -0.16, y, 23);
        g.fillRect(10, y, 44, 23);
      }
      g.strokeStyle = shade(c, -0.25);
      g.lineWidth = 2;
      g.strokeRect(10, 8, 44, 22);
      g.strokeRect(10, 34, 44, 24);
      g.fillStyle = a;
      g.beginPath();
      g.arc(48, 34, 2.8, 0, Math.PI * 2);
      g.fill();
      bevel(g, 0.12);
      return;
    case "leaves":
    case "straw": {
      const straw = face.p === "straw";
      fill(g, shade(c, -0.13));
      for (let i = 0; i < (straw ? 210 : 115); i++) {
        const x = r() * SIZE;
        const y = r() * SIZE;
        const dx = (r() - 0.5) * (straw ? 5 : 18);
        const dy = 6 + r() * (straw ? 16 : 7);
        const width = straw ? 1.4 : 4 + r() * 3;
        g.fillStyle = shade(r() < 0.5 ? c : a, (r() - 0.5) * 0.23);
        leaf(g, x, y, dx, dy, width);
        if (y + dy > SIZE) leaf(g, x, y - SIZE, dx, dy, width);
      }
      return;
    }
    case "rug": {
      // D199: an ornamental carpet: a dark field (c) with a light border and a stepped medallion (a), small diamonds in the corners
      fill(g, shade(c, -0.08));
      g.fillStyle = a;
      g.fillRect(3, 3, SIZE - 6, 4);
      g.fillRect(3, SIZE - 7, SIZE - 6, 4);
      g.fillRect(3, 3, 4, SIZE - 6);
      g.fillRect(SIZE - 7, 3, 4, SIZE - 6);
      g.fillStyle = c;
      g.fillRect(9, 9, SIZE - 18, SIZE - 18);
      const diamond = (cx: number, cy: number, rx: number, ry: number, colour: string) => {
        g.fillStyle = colour;
        g.beginPath();
        g.moveTo(cx, cy - ry);
        g.lineTo(cx + rx, cy);
        g.lineTo(cx, cy + ry);
        g.lineTo(cx - rx, cy);
        g.closePath();
        g.fill();
      };
      diamond(32, 32, 19, 21, a);
      diamond(32, 32, 14, 16, shade(c, -0.25));
      diamond(32, 32, 8, 9, a);
      diamond(32, 32, 3, 4, shade(c, 0.2));
      for (const [x, y] of [[15, 15], [49, 15], [15, 49], [49, 49]] as const) diamond(x, y, 4, 4, shade(a, -0.15));
      for (let x = 10; x < SIZE - 9; x += 6) {
        g.fillStyle = shade(c, -0.3);
        g.fillRect(x, 4.5, 3, 1);
        g.fillRect(x, SIZE - 5.5, 3, 1);
      }
      if (!flat) for (let i = 0; i < 260; i++) {
        g.fillStyle = r() < 0.5 ? "rgba(0,0,0,0.06)" : "rgba(255,255,255,0.05)";
        g.fillRect(r() * SIZE, r() * SIZE, 1, 1);
      }
      return;
    }
    case "parquet":
      for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) {
        const vertical = (x + y) % 2 === 0;
        for (let k = 0; k < 4; k++) {
          const tone = shade(k % 2 ? c : a, (r() - 0.5) * 0.08);
          const grad = vertical ? g.createLinearGradient(x * 32 + k * 8, 0, x * 32 + k * 8 + 8, 0) : wash(g, tone, 0.1, y * 32 + k * 8, 8);
          if (vertical) {
            grad.addColorStop(0, shade(tone, 0.1));
            grad.addColorStop(1, shade(tone, -0.1));
          }
          g.fillStyle = grad;
          if (vertical) g.fillRect(x * 32 + k * 8, y * 32, 8, 32);
          else g.fillRect(x * 32, y * 32 + k * 8, 32, 8);
        }
      }
      g.strokeStyle = "rgba(0,0,0,0.18)";
      g.strokeRect(0, 0, 32, 32);
      g.strokeRect(32, 32, 32, 32);
      return;
    case "herring":
      fill(g, shade(a, -0.16));
      for (let col = 0; col < 4; col++) {
        g.save();
        g.translate(col * 16, col % 2 ? 12 : 0);
        g.transform(1, col % 2 ? -0.75 : 0.75, 0, 1, 0, 0);
        for (let y = -16; y < SIZE; y += 8) {
          g.fillStyle = wash(g, shade(c, (col % 2 ? -0.07 : 0.04) + r() * 0.06), 0.09, y, 8);
          g.fillRect(0.4, y + 0.5, 15.2, 7);
        }
        g.restore();
      }
      return;
    case "halfTimber":
      fill(g, c);
      noise(g, r, c, 100, 0.03);
      g.strokeStyle = wash(g, a, 0.14);
      g.lineWidth = 6;
      g.strokeRect(3, 3, SIZE - 6, SIZE - 6);
      g.beginPath();
      g.moveTo(6, SIZE - 6);
      g.lineTo(SIZE - 6, 6);
      g.moveTo(SIZE / 2, 3);
      g.lineTo(SIZE / 2, SIZE - 3);
      g.stroke();
      return;
    case "bamboo":
      fill(g, shade(a, -0.1));
      for (let x = 0; x < SIZE; x += 16) {
        const stalk = g.createLinearGradient(x, 0, x + 16, 0);
        stalk.addColorStop(0, a);
        stalk.addColorStop(0.35, shade(c, 0.14));
        stalk.addColorStop(1, shade(c, -0.24));
        g.fillStyle = stalk;
        g.fillRect(x + 1, 0, 14, SIZE);
        g.fillStyle = "rgba(255,255,255,0.2)";
        g.fillRect(x + 4, 0, 2, SIZE);
        g.fillStyle = shade(a, -0.2);
        const y = 10 + r() * 20;
        g.fillRect(x + 1, y, 14, 2);
        g.fillRect(x + 1, y + 32, 14, 2);
      }
      return;
    case "painting": {
      // a small landscape: sky (c) over two rows of hills (a) with a sun; a painting's canvas shows the middle of the tile
      const sky = g.createLinearGradient(0, 10, 0, 34);
      sky.addColorStop(0, shade(c, 0.35));
      sky.addColorStop(0.55, c);
      sky.addColorStop(1, "#ffdda1");
      g.fillStyle = sky;
      g.fillRect(0, 0, SIZE, SIZE);
      g.fillStyle = shade(c, 0.75);
      g.beginPath();
      g.arc(40, 24, 4.5, 0, Math.PI * 2);
      g.fill();
      const hills = (base: number, amp: number, phase: number, colour: string) => {
        g.fillStyle = colour;
        g.beginPath();
        g.moveTo(0, SIZE);
        for (let x = 0; x <= SIZE; x += 2) g.lineTo(x, base - Math.sin(x / 9 + phase) * amp - Math.sin(x / 4.3 + phase * 2) * amp * 0.3);
        g.lineTo(SIZE, SIZE);
        g.fill();
      };
      hills(31, 3, 1.2, shade(a, 0.25));
      hills(35, 2.5, 3.1, a);
      for (let i = 0; i < 40; i++) {
        g.fillStyle = shade(a, (r() - 0.5) * 0.4);
        g.fillRect(Math.floor(r() * SIZE), 38 + Math.floor(r() * (SIZE - 38)), 1, 1);
      }
      return;
    }
    case "lava": {
      // molten rock: glowing veins (a) through dark crust (c); a bright c with a dark a is a pool of lava
      fill(g, c);
      noise(g, r, c, 200, 0.12);
      g.strokeStyle = a;
      for (let i = 0; i < 9; i++) {
        g.lineJoin = "round";
        g.lineCap = "round";
        g.lineWidth = 1 + r() * 2.5;
        g.beginPath();
        let x = r() * SIZE;
        let y = r() * SIZE;
        g.moveTo(x, y);
        for (let k = 0; k < 4; k++) {
          x += (r() - 0.5) * 26;
          y += (r() - 0.5) * 26;
          g.lineTo(x, y);
        }
        g.stroke();
        g.globalAlpha = 0.22;
        g.lineWidth += 4;
        g.stroke();
        g.globalAlpha = 1;
      }
      flecks(g, r, 20, () => "rgba(255,240,180,0.55)", 1.2);
      return;
    }
    case "hull": {
      // spaceship plating: panels with seams, rivets and a glowing strip (a)
      fill(g, wash(g, c, 0.12));
      g.fillStyle = shade(c, -0.25);
      for (const v of [0, 31]) {
        g.fillRect(0, v, SIZE, 2);
        g.fillRect(v, 0, 2, SIZE);
      }
      g.fillStyle = shade(c, 0.25);
      for (const v of [2, 33]) {
        g.fillRect(0, v, SIZE, 1);
        g.fillRect(v, 0, 1, SIZE);
      }
      g.fillStyle = shade(c, -0.35);
      for (const x of [6, 26, 38, 58]) for (const y of [6, 26, 38, 58]) {
        g.beginPath();
        g.arc(x, y, 1.15, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = a;
      g.fillRect(10, 45, 16, 3);
      g.fillRect(42, 14, 3, 12);
      return;
    }
    case "hieroglyph": {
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
      return;
    }
    case "flame": {
      const fire = g.createLinearGradient(0, SIZE, 0, 0);
      fire.addColorStop(0, c);
      fire.addColorStop(0.35, "#ffbd29");
      fire.addColorStop(1, a);
      fill(g, fire);
      return;
    }
    case "portal": {
      const glow = g.createRadialGradient(32, 32, 0, 32, 32, 29);
      glow.addColorStop(0, "#fffaff");
      glow.addColorStop(0.18, c);
      glow.addColorStop(0.54, a);
      glow.addColorStop(0.81, "#24134b");
      glow.addColorStop(0.86, "#9247eb");
      glow.addColorStop(0.89, "#f4cbff");
      glow.addColorStop(0.93, "#8638d8");
      glow.addColorStop(1, "#24153e");
      fill(g, glow);
      g.save();
      g.translate(32, 32);
      for (let i = 0; i < 5; i++) {
        g.rotate(2 * Math.PI / 5);
        g.fillStyle = i % 2 ? "#99daff99" : "#ffeaff88";
        g.beginPath();
        g.moveTo(0, -25);
        g.bezierCurveTo(22, -16, 14, 4, 0, 0);
        g.bezierCurveTo(9, 1, 20, -12, 0, -25);
        g.fill();
      }
      g.fillStyle = "#fffaff";
      for (let i = 0; i < 36; i++) {
        g.rotate(2.4);
        const size = 0.35 + r() * 0.8;
        g.fillRect(8 + r() * 17, 0, size, size);
      }
      g.restore();
      return;
    }
    case "light": {
      const grad = g.createRadialGradient(32, 32, 4, 32, 32, 40);
      grad.addColorStop(0, "#ffffff");
      grad.addColorStop(0.28, shade(c, 0.55));
      grad.addColorStop(0.66, c);
      grad.addColorStop(1, a);
      g.fillStyle = grad;
      g.fillRect(0, 0, SIZE, SIZE);
      return;
    }
  }
}

const textures = new Map<string, THREE.CanvasTexture>();
const materials = new Map<string, THREE.Material>();
const faceKey = (face: Face): string => `${face.p}|${face.c}|${face.a ?? ""}`;

/**
 * the relief of a surface: its picture without the bevel. With the bevel, the dark bottom and right edge of every face sank into a groove
 * and the light top and left rose into a ridge, so neighbouring blocks looked split by gaps and the sun drew false shadows along them.
 * Drawn at the pattern size (the relief needs no more detail): 16 KB per surface.
 */
const bumps = new Map<string, THREE.CanvasTexture>();
function bumpTexture(face: Face): THREE.CanvasTexture {
  const key = faceKey(face);
  let t = bumps.get(key);
  if (!t) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = face.p === "rockfield" ? SIZE * 2 : SIZE;
    // read back once into the texture arrays (copyLayer, writeBump): a canvas kept in memory, not on the GPU, so no readback stall
    const g = canvas.getContext("2d", { willReadFrequently: true })!;
    g.scale(canvas.width / SIZE, canvas.height / SIZE);
    flat = true;
    try {
      draw(g, face, rngOf(key));
    } finally {
      flat = false;
    }
    t = new THREE.CanvasTexture(canvas);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = face.p === "grassSide" ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    bumps.set(key, t);
  }
  return t;
}

export function faceTexture(face: Face): THREE.CanvasTexture {
  const key = faceKey(face);
  let t = textures.get(key);
  if (!t) {
    // drawn at twice the pattern size (D130): crisper lines when zoomed in, 64 KB per surface
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = SIZE * (face.p === "rockfield" ? 4 : 2);
    // read back into the texture arrays and the far view's colours: kept in memory (a GPU canvas stalls on every read, ~1 s per first load)
    const g = canvas.getContext("2d", { willReadFrequently: true })!;
    g.scale(canvas.width / SIZE, canvas.height / SIZE);
    draw(g, face, rngOf(key));
    t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = face.p === "grassSide" ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    t.anisotropy = 4;
    textures.set(key, t);
  }
  return t;
}

/** the darkened corners of a solid block under solid cubes (the beautiful look; the `skyCorners` instance attribute, see engine.ts) */
function skyCornersShader(shader: THREE.WebGLProgramParametersWithUniforms): void {
  // Interpolate the four samples with the existing vertex tint, including rotated cubes.
  shader.vertexShader = "attribute vec4 skyCorners;\n" + shader.vertexShader.replace("#include <color_vertex>", `
    #include <color_vertex>
    vec3 offset = mat3(instanceMatrix) * position;
    vec2 corner = step(vec2(0.0), offset.xz);
    vec2 row = mix(skyCorners.xy, skyCorners.zw, corner.y);
    float sky = mix(row.x, row.y, corner.x);
    vec3 illumination = sky == 0.0 ? vec3(1.95, 1.28, 0.82) : vec3(sky);
    vColor.rgb *= mix(vec3(1.0), illumination, max(normal.y, 0.0));
  `);
}

/**
 * 2026-12-13: the real blocks dissolve while the far view's columns take over (engine.ts, overview.ts): above 0 a share of their pixels
 * is left out in a fine fixed pattern, the columns beneath show through. Shared by every block material.
 */
export const worldFade = { value: 0 };
/** materials that had no shader of their own before the dissolve was added (see layeredSurface) */
const plainShader = new WeakSet<THREE.Material>();
function fadeShader(shader: THREE.WebGLProgramParametersWithUniforms, site?: "place"): void {
  // a chunk just loaded builds itself block by block (growth.ts)
  growBlocks(shader, site);
  shader.uniforms.worldFade = worldFade;
  shader.fragmentShader = "uniform float worldFade;\n" + shader.fragmentShader.replace(
    "#include <clipping_planes_fragment>",
    `#include <clipping_planes_fragment>
    if (worldFade > 0.0) {
      // interleaved gradient noise: an even, fine pattern per screen pixel
      float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      if (n < worldFade) discard;
    }`,
  );
  // 2026-12-14: the drifting cloud shadows (sky.ts) on every block material too
  cloudShader(shader);
}
function fadeable(m: THREE.Material): void {
  const prepare = m.onBeforeCompile;
  const key = m.customProgramCacheKey();
  m.customProgramCacheKey = () => key + "|fade|clouds";
  m.onBeforeCompile = function (shader, renderer) {
    prepare.call(this, shader, renderer);
    fadeShader(shader);
  };
}

/**
 * one shared material per surface (never disposed while the page is open: chunks come and go, materials stay); `motion`: the variant of
 * the plants that sway and the boats that rock (sky.ts)
 */
export function faceMaterial(face: Face, corners = false, motion?: Motion): THREE.Material {
  const key = faceKey(face) + (corners ? "|corners" : "") + (motion ? `|${motion}` : "");
  let m = materials.get(key);
  if (!m) {
    const map = faceTexture(face);
    // light and molten lava (a bright base) glow: the sun and the shade do not darken them; dark magma rock is lit as usual
    if (face.p === "flame" || face.p === "light" || face.p === "portal" || (face.p === "lava" && rgb(face.c).reduce((x, y) => x + y) > 300)) m = new THREE.MeshBasicMaterial({ map });
    else if (face.p === "glass") m = new THREE.MeshLambertMaterial({ map, transparent: true, opacity: 0.62, depthWrite: false });
    else m = new THREE.MeshLambertMaterial({ map });
    // Project the same four-cell field across every instance, even across region boundaries.
    if (face.p === "rockfield") {
      m.onBeforeCompile = (shader) => {
        shader.vertexShader = "attribute float fieldMask;\n" + shader.vertexShader.replace("#include <begin_vertex>", `
          #include <begin_vertex>
          #ifdef USE_INSTANCING
            vec3 axis = mat3(instanceMatrix) * normal;
            int side = abs(axis.x) > 0.5 ? 0 : abs(axis.y) > 0.5 ? 2 : 4;
            if (axis.x + axis.y + axis.z < 0.0) side++;
            if ((int(fieldMask) & (1 << side)) != 0) transformed = vec3(0.0);
          #endif
        `);
        shader.vertexShader = shader.vertexShader.replace("#include <uv_vertex>", `
          #include <uv_vertex>
          #ifdef USE_INSTANCING
            vec3 p = (instanceMatrix * vec4(position, 1.0)).xyz;
            vec3 n = abs(mat3(instanceMatrix) * normal);
          #else
            vec3 p = position;
            vec3 n = abs(normal);
          #endif
          vMapUv = (n.y > 0.5 ? p.xz : n.x > 0.5 ? p.zy : p.xy) / ${FIELD_SPAN}.0;
          #ifdef USE_BUMPMAP
            vBumpMapUv = vMapUv;
          #endif
        `);
      };
    }
    if (corners) {
      const prepare = m.onBeforeCompile;
      const program = m.customProgramCacheKey();
      m.customProgramCacheKey = () => program + "|corners";
      m.onBeforeCompile = function (shader, renderer) {
        prepare.call(this, shader, renderer);
        if (detail) skyCornersShader(shader);
      };
    }
    if (motion) {
      const prepare = m.onBeforeCompile;
      const program = m.customProgramCacheKey();
      m.customProgramCacheKey = () => `${program}|${motion}`;
      m.onBeforeCompile = function (shader, renderer) {
        prepare.call(this, shader, renderer);
        motionShader(shader, motion);
      };
    }
    // the sun's shadow map keeps the faces turned to the sun (three.js keeps the far faces by default): with the far faces, a shadow
    // thrown on the top of a lower block let a strip of light through along the wall that casts it, and shadows of neighbours had gaps
    m.shadowSide = THREE.FrontSide;
    reliefs.set(m, face);
    if (m.onBeforeCompile === THREE.Material.prototype.onBeforeCompile) plainShader.add(m);
    fadeable(m);
    applyDetail(m);
    materials.set(key, m);
  }
  return m;
}

/** "beautiful" graphics: the picture of a surface is also its relief (mortar and grooves sink, so the sun draws them) */
let detail = false;
const reliefs = new WeakMap<THREE.Material, Face>();
function applyDetail(m: THREE.Material): void {
  if (!(m instanceof THREE.MeshLambertMaterial) || m.transparent) return;
  const face = reliefs.get(m);
  m.bumpMap = detail && face ? bumpTexture(face) : null;
  m.bumpScale = 2.2;
  m.needsUpdate = true;
}
export function setSurfaceDetail(on: boolean): void {
  detail = on;
  for (const m of materials.values()) {
    applyDetail(m);
    // the shadow switch recompiles every material
    m.needsUpdate = true;
  }
  const arrays = [cubes, ...shapeLayers, merged].filter((m) => m !== null);
  if (arrays.length && on) for (let i = 0; i < layerFaces.length; i++) writeBump(i);
  for (const m of arrays) {
    m.bumpMap = on ? blank() : null;
    m.needsUpdate = true;
  }
}

// ---------- every solid cube of a region in one mesh: the surfaces as layers of one array texture ----------

/**
 * A region's solid cubes of every type are drawn by one mesh with one material (one draw call instead of one per type and surface).
 * Each instance names the layers of its top and side surfaces (`surface`); the layers hold the very pictures and reliefs the surface's
 * own material uses, so the look does not change. Surfaces drawn another way (glowing, glass, rock fields, any surface whose material
 * changes its shader) keep their own meshes: see `layeredSurface`.
 */
const LAYER = SIZE * 2;
const BUMP = SIZE;
const layers = new Map<string, number>();
const layerFaces: Face[] = [];
/** the surfaces a cube may ask for (its top and sides, and the earth of buried turf) */
let cubeKeys: Set<string> | null = null;
function cubeSurfaces(): ReadonlySet<string> {
  if (!cubeKeys) {
    cubeKeys = new Set();
    for (const t of BLOCK_TYPES) {
      if (t.shape !== "cube") continue;
      const turf = t.faces[1]?.p === "grassSide" ? [{ p: "dirt" as const, c: t.faces[1].c }] : [];
      for (const face of [t.faces[0], t.faces[1], ...turf]) if (face && layeredSurface(face)) cubeKeys.add(faceKey(face));
    }
  }
  return cubeKeys;
}
const room = new LayerRoom(cubeSurfaces);
/** the graphics card's MAX_ARRAY_TEXTURE_LAYERS */
export function setLayerLimit(max: number): void {
  room.max = max;
}
const surfaceMaps = { value: null as THREE.DataArrayTexture | null };
const surfaceBumps = { value: null as THREE.DataArrayTexture | null };
/** the layers holding a window picture (-1: none); a window beyond the first eight simply stays unlit */
const windowLayers = { value: [-1, -1, -1, -1, -1, -1, -1, -1] };
/** layers whose relief is in surfaceBumps (reliefs are drawn only for the beautiful look) */
const bumpDone = new Set<number>();
/** arrays not yet sent to the graphics card: sent whole, not layer by layer */
const fresh = new WeakSet<THREE.Texture>();
let cubes: THREE.MeshLambertMaterial | null = null;
/** 2026-12-22: the same for the plain surfaces of every other shape (layers per vertex); [1] with the darkened corners (floors) */
const shapeLayers: [THREE.MeshLambertMaterial | null, THREE.MeshLambertMaterial | null] = [null, null];
/** 2026-12-23: and for the pieces of different shapes joined in one mesh (mergedParts.ts) */
let merged: THREE.MeshLambertMaterial | null = null;
let blankTexture: THREE.DataTexture | null = null;

/** a white pixel: switches the material's map and relief code on; the pictures come from the arrays */
function blank(): THREE.DataTexture {
  if (!blankTexture) {
    blankTexture = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    blankTexture.needsUpdate = true;
  }
  return blankTexture;
}

/** whether a surface can be a layer: drawn by a plain lit, opaque material at the usual picture size, without a shader of its own */
export function layeredSurface(face: Face): boolean {
  // 2026-12-19: molten rock creeps and breathes in its own material (sky.ts lava), so it is never a layer
  if (face.p === "lava") return false;
  const m = faceMaterial(face);
  return (
    m instanceof THREE.MeshLambertMaterial &&
    !m.transparent &&
    plainShader.has(m) &&
    (m.map?.image as HTMLCanvasElement | undefined)?.width === LAYER
  );
}

/**
 * whether a surface can be a layer of the joined mesh (mergedParts.ts), whose material can also leave a surface unlit: a plain lit one, or a
 * glowing one with nothing but its picture
 */
export function mergedSurface(face: Face): "lit" | "unlit" | null {
  if (layeredSurface(face)) return "lit";
  if (face.p === "lava" || face.p === "portal") return null;
  const m = faceMaterial(face);
  return m instanceof THREE.MeshBasicMaterial && !m.transparent && plainShader.has(m) && (m.map?.image as HTMLCanvasElement | undefined)?.width === LAYER ? "unlit" : null;
}

function arrayTexture(size: number, depth: number, colour: boolean, from: THREE.DataArrayTexture | null): THREE.DataArrayTexture {
  const channels = colour ? 4 : 1;
  const data = new Uint8Array(size * size * channels * depth);
  if (from) data.set(from.image.data as Uint8Array);
  const t = new THREE.DataArrayTexture(data, size, size, depth);
  t.format = colour ? THREE.RGBAFormat : THREE.RedFormat;
  if (colour) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = colour ? 4 : 1;
  t.needsUpdate = true;
  fresh.add(t);
  t.onUpdate = () => fresh.delete(t);
  from?.dispose();
  return t;
}

/** copies a canvas into a layer, bottom row first (as a canvas texture is turned for three.js) */
function copyLayer(target: THREE.DataArrayTexture, layer: number, canvas: HTMLCanvasElement, channels: number): void {
  const size = target.image.width;
  const pixels = canvas.getContext("2d")!.getImageData(0, 0, size, size).data;
  const data = target.image.data as Uint8Array;
  const base = layer * size * size * channels;
  for (let row = 0; row < size; row++) {
    const from = (size - 1 - row) * size * 4;
    const to = base + row * size * channels;
    if (channels === 4) data.set(pixels.subarray(from, from + size * 4), to);
    else for (let x = 0; x < size; x++) data[to + x] = pixels[from + x * 4]!;
  }
  if (!fresh.has(target)) target.addLayerUpdate(layer);
  target.needsUpdate = true;
}

function writeBump(layer: number): void {
  if (bumpDone.has(layer) || !surfaceBumps.value) return;
  copyLayer(surfaceBumps.value, layer, bumpTexture(layerFaces[layer]!).image as HTMLCanvasElement, 1);
  bumpDone.add(layer);
}

/** the layer of a surface in the arrays (added on first use; the arrays grow by doubling) */
export function surfaceLayer(face: Face): number {
  const key = faceKey(face);
  let layer = layers.get(key);
  if (layer !== undefined) return layer;
  if (!room.take(key)) return -1;
  layer = layerFaces.length;
  layers.set(key, layer);
  layerFaces.push(face);
  // 2026-12-14: the window layers light up now and then (see cubeMaterial)
  if (face.p === "window" && cubeSurfaces().has(key)) {
    const free = windowLayers.value.indexOf(-1);
    if (free >= 0) windowLayers.value[free] = layer;
  }
  const depth = surfaceMaps.value?.image.depth ?? 0;
  if (layer >= depth) {
    const grown = Math.min(room.max, Math.max(32, depth * 2));
    surfaceMaps.value = arrayTexture(LAYER, grown, true, surfaceMaps.value);
    surfaceBumps.value = arrayTexture(BUMP, grown, false, surfaceBumps.value);
  }
  copyLayer(surfaceMaps.value!, layer, faceTexture(face).image as HTMLCanvasElement, 4);
  if (detail) writeBump(layer);
  return layer;
}

/** the material of the region cube meshes; their geometry carries `surface` (top layer, side layer; +0.5: a turf side, held at its edges) */
export function cubeMaterial(): THREE.MeshLambertMaterial {
  return (cubes ??= layeredMaterial("cube", true));
}

/**
 * 2026-12-22: one material for the plain surfaces of all other shapes: each vertex of their geometry names its layer (`surfaceLayer`, see
 * engine.ts layeredParts). A mesh then draws those surfaces in one call, and the renderer changes material far less often: at a middle zoom
 * several hundred meshes are in view. `corners`: floors, which darken their corners like solid cubes.
 */
export function shapeMaterial(corners: boolean): THREE.MeshLambertMaterial {
  return (shapeLayers[corners ? 1 : 0] ??= layeredMaterial("shape", corners));
}

/** 2026-12-23: the material of the joined meshes (mergedParts.ts): layer, shade, motion and glow by vertex */
export function mergedMaterial(): THREE.MeshLambertMaterial {
  return (merged ??= layeredMaterial("merged", false));
}

/** what each kind's geometry carries, and how the shader reads its layer (+0.5 or a flag: a turf side) */
const LAYER_INPUT = {
  cube: { attributes: "attribute vec2 surface;", layer: "float pick = normal.y > 0.5 ? surface.x : surface.y; vLayer = floor(pick + 0.01); vHeld = pick - vLayer > 0.25 ? 1.0 : 0.0;" },
  shape: { attributes: "attribute float surfaceLayer;", layer: "vLayer = floor(surfaceLayer + 0.01); vHeld = surfaceLayer - vLayer > 0.25 ? 1.0 : 0.0;" },
  merged: { attributes: "attribute vec2 layerOf;\nattribute vec4 place;\nattribute vec4 look;\nuniform float worldTime;\nuniform float worldMotion;\nvarying vec4 vLook;", layer: "vLayer = layerOf.x; vHeld = layerOf.y; vWinSeed += place.xyz;" },
} as const;

function layeredMaterial(kind: keyof typeof LAYER_INPUT, corners: boolean): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ map: blank() });
  m.bumpMap = detail ? blank() : null;
  m.bumpScale = 2.2;
  m.shadowSide = THREE.FrontSide;
  m.customProgramCacheKey = () => `surfaceLayers|${kind}|${corners}|${detail}|fade|clouds|windows`;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.surfaceMaps = surfaceMaps;
    shader.uniforms.surfaceBumps = surfaceBumps;
    shader.uniforms.worldTime = worldTime;
    shader.uniforms.worldMotion = worldMotion;
    shader.uniforms.windowLayers = windowLayers;
    shader.vertexShader =
      `${LAYER_INPUT[kind].attributes}\n` + "flat varying float vLayer;\nflat varying float vHeld;\nflat varying vec3 vWinSeed;\n" +
      shader.vertexShader.replace(
        "#include <uv_vertex>",
        `#include <uv_vertex>
        #ifdef USE_INSTANCING
          vWinSeed = instanceMatrix[3].xyz + normal * 0.31;
        #else
          vWinSeed = normal * 0.31;
        #endif
        // a cube: tops (the shape's own up) take the first layer, every other face the second
        ${LAYER_INPUT[kind].layer}`,
      );
    if (kind === "merged") shader.vertexShader = shader.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>\n${mergedVertex()}`);
    // a turf side is held at its top and bottom edges like its own picture (clamped there, repeated elsewhere)
    const held = (size: number) => `vec2 heldUv${size}(vec2 uv) { if (vHeld > 0.5) uv.y = clamp(uv.y, ${(0.5 / size).toFixed(6)}, ${(1 - 0.5 / size).toFixed(6)}); return uv; }`;
    shader.fragmentShader =
      `uniform highp sampler2DArray surfaceMaps;\nuniform highp sampler2DArray surfaceBumps;\nflat varying float vLayer;\nflat varying float vHeld;\n${held(LAYER)}\n${held(BUMP)}\n` +
      `uniform float worldTime;\nuniform float worldMotion;\nuniform float windowLayers[8];\nflat varying vec3 vWinSeed;\n${kind === "merged" ? "varying vec4 vLook;\n" : ""}${WINDOW_LIT}\n` +
      shader.fragmentShader
        .replace("#include <map_fragment>", `diffuseColor *= texture(surfaceMaps, vec3(heldUv${LAYER}(vMapUv), vLayer));${kind === "merged" ? mergedColour() : ""}`)
        .replace(
          "#include <opaque_fragment>",
          kind === "merged" ? `${mergedLight()}\n#include <opaque_fragment>` : `if (worldMotion > 0.0) {
            bool isWindow = false;
            for (int i = 0; i < 8; i++) isWindow = isWindow || abs(windowLayers[i] - vLayer) < 0.5;
            if (isWindow) ${WINDOW_LIGHT}
          }
          #include <opaque_fragment>`,
        )
        .replace(
          "#include <bumpmap_pars_fragment>",
          THREE.ShaderChunk.bumpmap_pars_fragment
            .replace("uniform sampler2D bumpMap;", "")
            .replace(/texture2D\( bumpMap, ([^)]*?) \)/g, `texture(surfaceBumps, vec3(heldUv${BUMP}($1), vLayer))`),
        );
    if (detail && corners) skyCornersShader(shader);
  };
  const prepare = m.onBeforeCompile;
  m.onBeforeCompile = function (shader, renderer) {
    prepare.call(this, shader, renderer);
    fadeShader(shader, kind === "merged" ? "place" : undefined);
  };
  return m;
}

/** the water surface: soft ripples, tiled */
export function waterTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const g = canvas.getContext("2d")!;
  g.scale(2, 2);
  fill(g, "#389ec6");
  const random = rngOf("water");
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
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function disposeTextures(): void {
  for (const m of materials.values()) m.dispose();
  for (const t of textures.values()) t.dispose();
  materials.clear();
  textures.clear();
  cubes?.dispose();
  cubes = null;
  for (const m of shapeLayers) m?.dispose();
  shapeLayers.fill(null);
  merged?.dispose();
  merged = null;
  surfaceMaps.value?.dispose();
  surfaceBumps.value?.dispose();
  surfaceMaps.value = surfaceBumps.value = null;
  blankTexture?.dispose();
  blankTexture = null;
  layers.clear();
  layerFaces.length = 0;
  room.clear();
  // the layer numbers start again: an old window number would light whatever surface takes it next (grass, roofs)
  windowLayers.value.fill(-1);
  bumpDone.clear();
}
