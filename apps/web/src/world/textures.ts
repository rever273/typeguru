import * as THREE from "three";
import type { Face } from "@typeguru/core";

/**
 * Procedural surfaces of TypeWorld: every material is drawn once on a 64×64 canvas from its pattern and two colours, with a seed taken
 * from the colours, so the same block looks the same everywhere and nothing is downloaded. Textures and materials are cached and shared
 * by every block of the same surface; `disposeTextures` frees them when the page closes.
 */

const SIZE = 64;
type Ctx = CanvasRenderingContext2D;

const rgb = (hex: string): [number, number, number] => {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
};
/** lighter (amount > 0) or darker (< 0) */
export const shade = (hex: string, amount: number): string => {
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
function dots(g: Ctx, r: () => number, n: number, colour: string | (() => string), size = 2): void {
  for (let i = 0; i < n; i++) {
    g.fillStyle = typeof colour === "string" ? colour : colour();
    const s = size * (0.5 + r());
    g.fillRect(Math.floor(r() * SIZE), Math.floor(r() * SIZE), Math.ceil(s), Math.ceil(s));
  }
}
function noise(g: Ctx, r: () => number, c: string, n = 260, amount = 0.07): void {
  dots(g, r, n, () => shade(c, (r() - 0.5) * 2 * amount), 2);
}
const fill = (g: Ctx, c: string) => {
  g.fillStyle = c;
  g.fillRect(0, 0, SIZE, SIZE);
};
function blobs(g: Ctx, r: () => number, n: number, colour: () => string, min: number, max: number): void {
  for (let i = 0; i < n; i++) {
    g.fillStyle = colour();
    g.beginPath();
    g.ellipse(r() * SIZE, r() * SIZE, min + r() * (max - min), min + r() * (max - min), r() * Math.PI, 0, Math.PI * 2);
    g.fill();
  }
}
/** rows of bricks/blocks with mortar lines */
function courses(g: Ctx, r: () => number, c: string, mortar: string, rows: number, perRow: number, gap: number): void {
  fill(g, mortar);
  const h = SIZE / rows;
  const w = SIZE / perRow;
  for (let row = 0; row < rows; row++) {
    const off = row % 2 ? w / 2 : 0;
    for (let i = -1; i <= perRow; i++) {
      const x = i * w + off;
      g.fillStyle = shade(c, (r() - 0.5) * 0.16);
      g.fillRect(x + gap / 2, row * h + gap / 2, w - gap, h - gap);
      g.fillStyle = "rgba(255,255,255,0.12)";
      g.fillRect(x + gap / 2, row * h + gap / 2, w - gap, 1.5);
      g.fillStyle = "rgba(0,0,0,0.12)";
      g.fillRect(x + gap / 2, row * h + h - gap / 2 - 1.5, w - gap, 1.5);
    }
  }
}

function draw(g: Ctx, face: Face, r: () => number): void {
  const c = face.c;
  const a = face.a ?? shade(c, -0.2);
  switch (face.p) {
    case "plain":
      fill(g, c);
      noise(g, r, c, 80, 0.025);
      bevel(g, 0.16);
      return;
    case "noise":
      fill(g, c);
      noise(g, r, c, 320, 0.06);
      dots(g, r, 30, a, 2);
      bevel(g);
      return;
    case "speckle":
      fill(g, c);
      noise(g, r, c, 200, 0.05);
      dots(g, r, 110, a, 2.2);
      dots(g, r, 40, shade(c, 0.25), 1.5);
      bevel(g);
      return;
    case "grass":
      fill(g, c);
      for (let i = 0; i < 420; i++) {
        g.fillStyle = shade(r() < 0.5 ? c : a, (r() - 0.5) * 0.2);
        g.fillRect(Math.floor(r() * SIZE), Math.floor(r() * SIZE), 1.5, 2 + r() * 3);
      }
      if (face.a && /#f/i.test(face.a)) dots(g, r, 14, face.a, 2.5);
      bevel(g, 0.08);
      return;
    case "grassSide": {
      fill(g, c);
      noise(g, r, c, 220, 0.08);
      g.fillStyle = a;
      g.fillRect(0, 0, SIZE, 12);
      for (let x = 0; x < SIZE; x += 3) g.fillRect(x, 12, 3, 2 + Math.floor(r() * 7));
      for (let i = 0; i < 80; i++) {
        g.fillStyle = shade(a, (r() - 0.5) * 0.25);
        g.fillRect(Math.floor(r() * SIZE), Math.floor(r() * 12), 2, 2);
      }
      bevel(g, 0.08);
      return;
    }
    case "dirt":
      fill(g, c);
      blobs(g, r, 14, () => shade(a, (r() - 0.5) * 0.2), 2, 5);
      noise(g, r, c, 220, 0.1);
      bevel(g, 0.08);
      return;
    case "sand":
      fill(g, c);
      dots(g, r, 380, () => (r() < 0.5 ? a : shade(c, 0.18)), 1.4);
      bevel(g, 0.08);
      return;
    case "gravel":
      fill(g, shade(c, -0.15));
      blobs(g, r, 46, () => shade(r() < 0.5 ? c : a, (r() - 0.5) * 0.3), 2, 4.5);
      bevel(g, 0.1);
      return;
    case "stone":
      fill(g, c);
      blobs(g, r, 9, () => shade(a, (r() - 0.5) * 0.15), 4, 10);
      noise(g, r, c, 200, 0.07);
      g.strokeStyle = shade(a, -0.2);
      g.lineWidth = 1;
      for (let i = 0; i < 3; i++) {
        g.beginPath();
        let x = r() * SIZE;
        let y = r() * SIZE;
        g.moveTo(x, y);
        for (let k = 0; k < 4; k++) g.lineTo((x += (r() - 0.5) * 16), (y += (r() - 0.5) * 16));
        g.stroke();
      }
      bevel(g);
      return;
    case "layers":
      fill(g, c);
      for (let y = 0; y < SIZE; y += 8) {
        g.fillStyle = shade((y / 8) % 2 ? a : c, (r() - 0.5) * 0.08);
        g.beginPath();
        g.moveTo(0, y);
        for (let x = 0; x <= SIZE; x += 8) g.lineTo(x, y + r() * 2);
        for (let x = SIZE; x >= 0; x -= 8) g.lineTo(x, y + 8 + r() * 2);
        g.fill();
      }
      noise(g, r, c, 120, 0.05);
      bevel(g);
      return;
    case "cobble":
      fill(g, shade(c, -0.35));
      for (let row = 0; row < 4; row++) {
        for (let col = 0; col < 4; col++) {
          g.fillStyle = shade(row * 3 + col * 7 + Math.floor(r() * 3) === 4 && face.a ? a : c, (r() - 0.5) * 0.22);
          const x = col * 16 + (row % 2 ? 8 : 0) + (r() - 0.5) * 3;
          g.beginPath();
          g.ellipse(x % SIZE, row * 16 + 8, 6.5 + r() * 1.5, 6 + r() * 1.2, r(), 0, Math.PI * 2);
          g.fill();
          if (x + 8 > SIZE) {
            g.beginPath();
            g.ellipse((x % SIZE) - SIZE, row * 16 + 8, 6.5, 6, 0, 0, Math.PI * 2);
            g.fill();
          }
        }
      }
      if (face.a && face.a !== shade(c, -0.2)) dots(g, r, 40, face.a, 3);
      bevel(g);
      return;
    case "bricks":
      courses(g, r, c, a, 8, 4, 2.5);
      bevel(g, 0.08);
      return;
    case "stoneBricks":
      courses(g, r, c, a, 4, 2, 3);
      noise(g, r, c, 120, 0.05);
      bevel(g, 0.1);
      return;
    case "planks":
      for (let i = 0; i < 4; i++) {
        const tone = shade(c, (r() - 0.5) * 0.14);
        g.fillStyle = tone;
        g.fillRect(0, i * 16, SIZE, 16);
        g.strokeStyle = shade(a, 0.05);
        g.globalAlpha = 0.35;
        for (let k = 0; k < 3; k++) {
          g.beginPath();
          const y = i * 16 + 3 + r() * 10;
          g.moveTo(0, y);
          g.bezierCurveTo(20, y + (r() - 0.5) * 3, 44, y + (r() - 0.5) * 3, SIZE, y);
          g.stroke();
        }
        g.globalAlpha = 1;
        g.fillStyle = shade(a, -0.25);
        g.fillRect(0, i * 16 + 15, SIZE, 1.5);
        const cut = (i % 2 ? 40 : 18) + r() * 4;
        g.fillRect(cut, i * 16, 1.5, 16);
        g.fillStyle = "rgba(255,255,255,0.14)";
        g.fillRect(0, i * 16, SIZE, 1.5);
      }
      return;
    case "crate": {
      // D162: a crate: boards across with dark gaps, a frame round the edge and a diagonal brace (a), nailed at the corners
      for (let i = 0; i < 4; i++) {
        g.fillStyle = shade(c, (r() - 0.5) * 0.14);
        g.fillRect(0, i * 16, SIZE, 16);
        g.fillStyle = shade(c, -0.4);
        g.fillRect(0, i * 16 + 15, SIZE, 1.5);
      }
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
    case "bark":
      fill(g, c);
      for (let x = 0; x < SIZE; x += 4) {
        g.fillStyle = shade(r() < 0.5 ? c : a, (r() - 0.5) * 0.25);
        g.fillRect(x + r() * 2, 0, 2 + r() * 2, SIZE);
      }
      if (rgb(c)[0] > 200) for (let i = 0; i < 12; i++) {
        g.fillStyle = a;
        g.fillRect(r() * SIZE, r() * SIZE, 5 + r() * 8, 2);
      }
      bevel(g, 0.08);
      return;
    case "rings": {
      fill(g, shade(a, -0.3));
      for (let k = 6; k >= 1; k--) {
        g.fillStyle = shade(k % 2 ? c : a, (r() - 0.5) * 0.06);
        g.beginPath();
        g.arc(32, 32, k * 4.6 + 2, 0, Math.PI * 2);
        g.fill();
      }
      bevel(g);
      return;
    }
    case "plaster":
      fill(g, c);
      blobs(g, r, 18, () => shade(c, (r() - 0.5) * 0.06), 3, 9);
      noise(g, r, c, 160, 0.03);
      bevel(g, 0.12);
      return;
    case "panel":
      fill(g, c);
      noise(g, r, c, 120, 0.03);
      g.strokeStyle = a;
      g.lineWidth = 2;
      g.strokeRect(5, 5, SIZE - 10, SIZE - 10);
      bevel(g, 0.18);
      return;
    case "tiles":
      fill(g, a);
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
        g.fillStyle = shade(c, (r() - 0.5) * 0.08);
        g.fillRect(x * 16 + 1, y * 16 + 1, 14, 14);
        g.fillStyle = "rgba(255,255,255,0.15)";
        g.fillRect(x * 16 + 1, y * 16 + 1, 14, 1.5);
      }
      return;
    case "paving":
      courses(g, r, c, a, 8, 4, 2);
      return;
    case "asphalt":
      fill(g, c);
      dots(g, r, 420, () => shade(r() < 0.5 ? c : a, (r() - 0.5) * 0.3), 1.6);
      return;
    case "line":
      fill(g, c);
      dots(g, r, 380, () => shade(c, (r() - 0.5) * 0.3), 1.6);
      g.fillStyle = a;
      g.fillRect(29, 4, 6, 24);
      g.fillRect(29, 36, 6, 24);
      return;
    case "zebra":
      fill(g, c);
      dots(g, r, 300, () => shade(c, (r() - 0.5) * 0.3), 1.6);
      g.fillStyle = a;
      for (let x = 4; x < SIZE; x += 16) g.fillRect(x, 0, 8, SIZE);
      return;
    case "roof":
      fill(g, shade(a, -0.2));
      for (let row = 0; row < 6; row++) {
        for (let col = -1; col < 5; col++) {
          const x = col * 16 + (row % 2 ? 8 : 0);
          g.fillStyle = shade(row % 2 ? c : shade(c, 0) , (r() - 0.5) * 0.14);
          g.beginPath();
          g.moveTo(x, row * 11);
          g.lineTo(x + 15, row * 11);
          g.lineTo(x + 15, row * 11 + 8);
          g.quadraticCurveTo(x + 7.5, row * 11 + 14, x, row * 11 + 8);
          g.fill();
        }
      }
      bevel(g, 0.06);
      return;
    case "metal":
      for (let x = 0; x < SIZE; x += 8) {
        const grad = g.createLinearGradient(x, 0, x + 8, 0);
        grad.addColorStop(0, shade(c, 0.18));
        grad.addColorStop(0.5, c);
        grad.addColorStop(1, shade(a, -0.15));
        g.fillStyle = grad;
        g.fillRect(x, 0, 8, SIZE);
      }
      bevel(g, 0.1);
      return;
    case "marble":
      fill(g, c);
      blobs(g, r, 10, () => shade(c, (r() - 0.5) * 0.08), 6, 14);
      g.strokeStyle = a;
      for (let i = 0; i < 4; i++) {
        g.globalAlpha = 0.35 + r() * 0.35;
        g.lineWidth = 0.8 + r() * 1.4;
        g.beginPath();
        g.moveTo(r() * SIZE, 0);
        g.bezierCurveTo(r() * SIZE, SIZE * 0.3, r() * SIZE, SIZE * 0.7, r() * SIZE, SIZE);
        g.stroke();
      }
      g.globalAlpha = 1;
      bevel(g, 0.14);
      return;
    case "glass":
      fill(g, c);
      g.fillStyle = "rgba(255,255,255,0.35)";
      g.beginPath();
      g.moveTo(8, SIZE);
      g.lineTo(30, 0);
      g.lineTo(40, 0);
      g.lineTo(18, SIZE);
      g.fill();
      g.strokeStyle = shade(face.a ?? "#ffffff", 0);
      g.lineWidth = 4;
      g.strokeRect(2, 2, SIZE - 4, SIZE - 4);
      return;
    case "window": {
      fill(g, c);
      const glass = face.a ?? "#8fcbe6";
      for (const [x, y] of [[9, 9], [34, 9], [9, 34], [34, 34]] as const) {
        const grad = g.createLinearGradient(x, y, x + 21, y + 21);
        grad.addColorStop(0, shade(glass, 0.35));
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
      fill(g, c);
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
      fill(g, shade(c, -0.15));
      blobs(g, r, 70, () => shade(r() < 0.55 ? c : a, (r() - 0.5) * 0.2), 2, 5);
      return;
    case "snow":
      fill(g, c);
      blobs(g, r, 20, () => shade(a, (r() - 0.5) * 0.05), 3, 8);
      dots(g, r, 60, "#ffffff", 1.5);
      bevel(g, 0.06);
      return;
    case "straw":
      fill(g, c);
      g.lineWidth = 1.4;
      for (let i = 0; i < 160; i++) {
        g.strokeStyle = shade(r() < 0.5 ? c : a, (r() - 0.5) * 0.3);
        const x = r() * SIZE;
        const y = r() * SIZE;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + (r() - 0.5) * 6, y + 6 + r() * 6);
        g.stroke();
      }
      bevel(g, 0.06);
      return;
    case "checker":
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
        g.fillStyle = (x + y) % 2 ? a : c;
        g.fillRect(x * 16, y * 16, 16, 16);
      }
      bevel(g, 0.1);
      return;
    case "parquet":
      for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) {
        const vertical = (x + y) % 2 === 0;
        for (let k = 0; k < 4; k++) {
          g.fillStyle = shade(k % 2 ? c : a, (r() - 0.5) * 0.08);
          if (vertical) g.fillRect(x * 32 + k * 8, y * 32, 8, 32);
          else g.fillRect(x * 32, y * 32 + k * 8, 32, 8);
        }
      }
      g.strokeStyle = "rgba(0,0,0,0.18)";
      g.strokeRect(0, 0, 32, 32);
      g.strokeRect(32, 32, 32, 32);
      return;
    case "herring":
      fill(g, shade(a, -0.2));
      for (let row = -1; row < 9; row++) {
        for (let col = 0; col < 4; col++) {
          g.fillStyle = shade(c, (r() - 0.5) * 0.14);
          g.save();
          g.translate(col * 16 + 8, row * 8 + (col % 2) * 4);
          g.rotate(col % 2 ? Math.PI / 4 : -Math.PI / 4);
          g.fillRect(-10, -2.5, 20, 5);
          g.restore();
        }
      }
      return;
    case "halfTimber":
      fill(g, c);
      noise(g, r, c, 100, 0.03);
      g.strokeStyle = a;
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
        g.fillStyle = shade(c, (r() - 0.5) * 0.1);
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
      sky.addColorStop(1, shade(c, -0.05));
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
      }
      dots(g, r, 30, "rgba(255,240,180,0.55)", 2);
      return;
    }
    case "hull": {
      // spaceship plating: panels with seams, rivets and a glowing strip (a)
      fill(g, c);
      noise(g, r, c, 120, 0.04);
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
      for (const x of [6, 26, 38, 58]) for (const y of [6, 26, 38, 58]) g.fillRect(x, y, 2, 2);
      g.fillStyle = a;
      g.fillRect(10, 45, 16, 3);
      g.fillRect(42, 14, 3, 12);
      return;
    }
    case "hieroglyph": {
      // carved signs in rows (a) on sandstone (c)
      fill(g, c);
      noise(g, r, c, 160, 0.06);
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
    case "light": {
      const grad = g.createRadialGradient(32, 32, 4, 32, 32, 40);
      grad.addColorStop(0, "#ffffff");
      grad.addColorStop(0.5, c);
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
    canvas.width = canvas.height = SIZE;
    flat = true;
    try {
      draw(canvas.getContext("2d")!, face, rngOf(key));
    } finally {
      flat = false;
    }
    t = new THREE.CanvasTexture(canvas);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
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
    canvas.width = canvas.height = SIZE * 2;
    const g = canvas.getContext("2d")!;
    g.scale(2, 2);
    draw(g, face, rngOf(key));
    t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    textures.set(key, t);
  }
  return t;
}

/** one shared material per surface (never disposed while the page is open: chunks come and go, materials stay) */
export function faceMaterial(face: Face): THREE.Material {
  const key = faceKey(face);
  let m = materials.get(key);
  if (!m) {
    const map = faceTexture(face);
    // light and molten lava (a bright base) glow: the sun and the shade do not darken them; dark magma rock is lit as usual
    if (face.p === "light" || (face.p === "lava" && rgb(face.c).reduce((x, y) => x + y) > 300)) m = new THREE.MeshBasicMaterial({ map });
    else if (face.p === "glass") m = new THREE.MeshLambertMaterial({ map, transparent: true, opacity: 0.62, depthWrite: false });
    else m = new THREE.MeshLambertMaterial({ map });
    // the sun's shadow map keeps the faces turned to the sun (three.js keeps the far faces by default): with the far faces, a shadow
    // thrown on the top of a lower block let a strip of light through along the wall that casts it, and shadows of neighbours had gaps
    m.shadowSide = THREE.FrontSide;
    reliefs.set(m, face);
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
}

/** the water surface: soft ripples, tiled */
export function waterTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#3fa9d4";
  g.fillRect(0, 0, 128, 128);
  const random = rngOf("water");
  for (let i = 0; i < 22; i++) {
    const x = random() * 128;
    const y = random() * 128;
    const length = 6 + random() * 13;
    const bend = (random() - 0.5) * 2;
    const opacity = 0.17 + random() * 0.12;
    const gradient = g.createLinearGradient(x, y, x + length, y);
    gradient.addColorStop(0, "rgba(255,255,255,0)");
    gradient.addColorStop(0.35, `rgba(255,255,255,${opacity})`);
    gradient.addColorStop(0.7, `rgba(255,255,255,${opacity * 0.8})`);
    gradient.addColorStop(1, "rgba(255,255,255,0)");
    g.strokeStyle = gradient;
    g.lineWidth = 1 + random() * 1.2;
    g.lineCap = "round";
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + length * 0.5, y + bend, x + length, y + bend * 0.35);
    g.stroke();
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
}
