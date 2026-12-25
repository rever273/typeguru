// The drawn surfaces of the letter album (albumBook.ts): paper, page edges, leather and the soft shadow.
import * as THREE from "three";

/** cream paper with a pixel frame and a shade towards the spine (side: -1 left page, 1 right page) */
export function paperTexture(side: -1 | 1): THREE.CanvasTexture {
  const w = 160, h = 214;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#f4e7c9";
  g.fillRect(0, 0, w, h);
  let seed = side > 0 ? 7 : 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = rnd() < 0.5 ? "rgba(160,120,60,0.07)" : "rgba(255,255,255,0.18)";
    g.fillRect(Math.floor(rnd() * w), Math.floor(rnd() * h), 1, 1);
  }
  // the gutter: darker towards the spine
  const gutter = g.createLinearGradient(side > 0 ? 0 : w, 0, side > 0 ? 28 : w - 28, 0);
  gutter.addColorStop(0, "rgba(120,80,30,0.28)");
  gutter.addColorStop(1, "rgba(120,80,30,0)");
  g.fillStyle = gutter;
  g.fillRect(0, 0, w, h);
  // a double pixel frame with corner diamonds
  g.fillStyle = "#c79f5e";
  const frame = (m: number) => {
    g.fillRect(m, m, w - 2 * m, 1);
    g.fillRect(m, h - m - 1, w - 2 * m, 1);
    g.fillRect(m, m, 1, h - 2 * m);
    g.fillRect(w - m - 1, m, 1, h - 2 * m);
  };
  frame(5);
  g.fillStyle = "rgba(199,159,94,0.55)";
  frame(7);
  g.fillStyle = "#b3843f";
  for (const [x, y] of [[5, 5], [w - 6, 5], [5, h - 6], [w - 6, h - 6]] as const) {
    g.fillRect(x - 2, y, 5, 1);
    g.fillRect(x, y - 2, 1, 5);
    g.fillRect(x - 1, y - 1, 3, 3);
  }
  const t = new THREE.CanvasTexture(canvas);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.LinearMipMapLinearFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** the edges of a stack of pages: thin lines */
export function edgeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 8;
  canvas.height = 32;
  const g = canvas.getContext("2d")!;
  for (let y = 0; y < 32; y++) {
    g.fillStyle = y % 3 === 0 ? "#d8c49c" : y % 3 === 1 ? "#f1e4c6" : "#e8d7b2";
    g.fillRect(0, y, 8, 1);
  }
  const t = new THREE.CanvasTexture(canvas);
  t.magFilter = THREE.NearestFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** leather with a pixel grain and a gold tooled border */
export function leatherTexture(): THREE.CanvasTexture {
  const w = 96, h = 128;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#6f1f2c";
  g.fillRect(0, 0, w, h);
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 1800; i++) {
    g.fillStyle = rnd() < 0.5 ? "rgba(0,0,0,0.12)" : "rgba(255,180,160,0.07)";
    g.fillRect(Math.floor(rnd() * w), Math.floor(rnd() * h), 1, 1);
  }
  g.fillStyle = "#d9a943";
  for (const m of [4, 7]) {
    g.fillRect(m, m, w - 2 * m, 1);
    g.fillRect(m, h - m - 1, w - 2 * m, 1);
    g.fillRect(m, m, 1, h - 2 * m);
    g.fillRect(w - m - 1, m, 1, h - 2 * m);
  }
  const t = new THREE.CanvasTexture(canvas);
  t.magFilter = THREE.NearestFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** a soft round shadow under the book */
export function blobTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const g = canvas.getContext("2d")!;
  const r = g.createRadialGradient(64, 64, 8, 64, 64, 64);
  r.addColorStop(0, "rgba(0,0,0,0.55)");
  r.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}
