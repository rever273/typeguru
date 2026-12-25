// What stands on two pages of the letter album (albumBook.ts): its measures and the voxels of every letter.
import * as THREE from "three";
import { voxelGlyph } from "./voxelFont";

export interface AlbumPage {
  alphabet: readonly string[];
  counts: Readonly<Record<string, number>>;
}

export const PAGE_W = 10;
export const PAGE_D = 13.4;
export const BLOCK_T = 0.8;
export const TOP = BLOCK_T;
const LETTER_V = 0.3;
const DIGIT_V = 0.11;
const COLS = 4;

export interface Spread {
  voxels: Voxel[];
  spots: THREE.Vector3[];
}

export interface Voxel {
  slot: number;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  colour: number;
  /** letter voxels pop up (scaled from the page); frames and wells are always there */
  pops: boolean;
}

/** a jewel colour for a letter: the hue walks the alphabet */
function letterColour(index: number, size: number, out: THREE.Color): THREE.Color {
  return out.setHSL((index / size + 0.02) % 1, 0.82, 0.5);
}

/** the voxels of a page spread: a sunk well per slot, the letter (raised in colour, or a grey imprint) and its count */
export function composeSpread(page: AlbumPage): Spread {
  const voxels: Voxel[] = [];
  const spots: THREE.Vector3[] = [];
  const { alphabet, counts } = page;
  const perPage = Math.ceil(alphabet.length / 2);
  const rowsN = Math.ceil(perPage / COLS);
  const cellW = (PAGE_W - 1.6) / COLS, cellD = (PAGE_D - 1.7) / rowsN;
  const colour = new THREE.Color();
  alphabet.forEach((ch, i) => {
    const side = i < perPage ? -1 : 1;
    const k = i < perPage ? i : i - perPage;
    const onPage = side < 0 ? perPage : alphabet.length - perPage;
    const row = Math.floor(k / COLS);
    const inRow = Math.min(COLS, onPage - row * COLS);
    const col = k % COLS;
    // a short last row is centred
    const x0 = side < 0 ? -PAGE_W + 0.8 : 0.92;
    const cx = x0 + (col + (COLS - inRow) / 2 + 0.5) * cellW;
    const cz = -PAGE_D / 2 + 0.85 + (row + 0.5) * cellD;
    const n = counts[ch] ?? 0;
    const ww = cellW - 0.3, wd = cellD - 0.3;
    // the well: a darker tile with a bevel (light edge far and left, dark edge near and right) so it reads as sunk
    voxels.push({ slot: i, x: cx, y: TOP + 0.004, z: cz, w: ww, h: 0.008, d: wd, colour: n ? 0xe9d6ad : 0xdccaa4, pops: false });
    voxels.push({ slot: i, x: cx, y: TOP + 0.03, z: cz - wd / 2, w: ww, h: 0.06, d: 0.08, colour: 0xb59562, pops: false });
    voxels.push({ slot: i, x: cx - ww / 2, y: TOP + 0.03, z: cz, w: 0.08, h: 0.06, d: wd, colour: 0xb59562, pops: false });
    voxels.push({ slot: i, x: cx, y: TOP + 0.03, z: cz + wd / 2, w: ww, h: 0.06, d: 0.08, colour: 0xfff4dc, pops: false });
    voxels.push({ slot: i, x: cx + ww / 2, y: TOP + 0.03, z: cz, w: 0.08, h: 0.06, d: wd, colour: 0xfff4dc, pops: false });
    const glyph = voxelGlyph(ch);
    if (!glyph) return;
    const top = cz - cellD / 2 + 0.42;
    const v = Math.min(LETTER_V, (cellD - 1.25) / glyph.height);
    const tint = n ? letterColour(i, alphabet.length, colour).getHex() : 0xbfae8c;
    for (const [c, r] of glyph.cells) {
      const x = cx + (c - (glyph.width - 1) / 2) * v;
      const z = top + r * v + v / 2;
      if (n) voxels.push({ slot: i, x, y: TOP + v * 0.5, z, w: v * 0.96, h: v, d: v * 0.96, colour: tint, pops: true });
      else voxels.push({ slot: i, x, y: TOP + 0.006, z, w: v * 0.9, h: 0.012, d: v * 0.9, colour: tint, pops: false });
    }
    if (n) {
      spots.push(new THREE.Vector3(cx, TOP + v, top + (glyph.height * v) / 2));
      const digits = `×${Math.min(n, 999)}`;
      const dz = top + glyph.height * v + 0.2;
      const widths = [...digits].map((d) => voxelGlyph(d)?.width ?? 3);
      const total = widths.reduce((a, b) => a + b + 1, -1) * DIGIT_V;
      let left = cx - total / 2;
      [...digits].forEach((d, j) => {
        const g = voxelGlyph(d);
        if (g) for (const [c, r] of g.cells) voxels.push({ slot: i, x: left + (c + 0.5) * DIGIT_V, y: TOP + 0.04, z: dz + (r + 0.5) * DIGIT_V, w: DIGIT_V * 0.95, h: 0.08, d: DIGIT_V * 0.95, colour: 0x5b3a1e, pops: true });
        left += (widths[j]! + 1) * DIGIT_V;
      });
    }
  });
  return { voxels, spots };
}
