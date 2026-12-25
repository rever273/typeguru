// Painters of surfaces (paint.ts): wood: planks, crates, trunks, parquet, timber frames and bamboo.
import { SIZE, fill, leaf, noise, rgb, shade, wash, type Painter } from "./brush";

const planks: Painter = (g, c, a, r) => {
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
};

const crate: Painter = (g, c, a, r) => {
  // D162: a crate: boards across with dark gaps, a frame round the edge and a diagonal brace (a), nailed at the corners
  planks(g, c, a, r);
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
};

const bark: Painter = (g, c, a, r) => {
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
};

const rings: Painter = (g, c, a, r) => {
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
};

const parquet: Painter = (g, c, a, r) => {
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
};

const herring: Painter = (g, c, a, r) => {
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
};

const halfTimber: Painter = (g, c, a, r) => {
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
};

const bamboo: Painter = (g, c, a, r) => {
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
};

export const woodPainters = {
  planks,
  crate,
  bark,
  rings,
  parquet,
  herring,
  halfTimber,
  bamboo,
} satisfies Record<string, Painter>;
