import * as THREE from "three";
import { TOWER } from "@typeguru/core";

/**
 * TG_013 stage 11: the typing statistics tower. A fixed landmark on a small grass islet; four screens show the site's practice figures
 * in a voxel (LED-matrix) look. The group is built once per site and the screens are redrawn only when the shown text changes.
 */
export interface TowerScreen {
  title: string;
  /** the figure, already a plain number; null draws the "unavailable" dash */
  value: number | null;
  footer: string;
}

const numberFormat = new Intl.NumberFormat("en");
const W = 768;
const H = 512;

/** 5x7 voxel glyphs of the figure: digits, the thousands comma and the dash */
const GLYPHS: Record<string, string[]> = {
  "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00010", "00100", "01000", "11111"],
  "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
  "6": ["00110", "01000", "10000", "11110", "10001", "10001", "01110"],
  "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  "9": ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
  ",": ["00", "00", "00", "00", "00", "01", "10"],
  "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
};

/** one lit voxel: a rounded square with a light top-left edge and a dark bottom-right edge */
function voxel(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, base: string, light: string, dark: string): void {
  const g = Math.max(1, Math.floor(s * 0.12));
  ctx.fillStyle = dark;
  ctx.fillRect(x, y, s - g, s - g);
  ctx.fillStyle = base;
  ctx.fillRect(x + g, y + g, s - 2 * g, s - 2 * g);
  ctx.fillStyle = light;
  ctx.fillRect(x + g, y + g, s - 2 * g, Math.max(1, g));
  ctx.fillRect(x + g, y + g, Math.max(1, g), s - 2 * g);
}

let scratch: HTMLCanvasElement | null = null;
/** any script as voxels: the text is drawn tiny, then every dark-enough pixel becomes a lit cell */
function pixelText(ctx: CanvasRenderingContext2D, text: string, cx: number, cy: number, maxW: number, size: number, base: string, light: string, dark: string): void {
  scratch ??= document.createElement("canvas");
  const s = scratch.getContext("2d", { willReadFrequently: true })!;
  const font = `600 ${size}px system-ui, "Segoe UI", "Noto Sans", sans-serif`;
  s.font = font;
  const wide = Math.ceil(s.measureText(text).width) + 2;
  scratch.width = wide;
  scratch.height = size + 4;
  s.font = font;
  s.textBaseline = "middle";
  s.fillStyle = "#fff";
  s.fillText(text, 1, (size + 4) / 2);
  const data = s.getImageData(0, 0, wide, size + 4).data;
  let cell = 6;
  while (cell > 2 && wide * cell > maxW) cell -= 1;
  const x0 = Math.round(cx - (wide * cell) / 2);
  const y0 = Math.round(cy - ((size + 4) * cell) / 2);
  for (let y = 0; y < size + 4; y++) for (let x = 0; x < wide; x++) if (data[(y * wide + x) * 4 + 3]! > 120) voxel(ctx, x0 + x * cell, y0 + y * cell, cell, base, light, dark);
}

/** the figure in 5x7 voxel digits, as large as fits */
function voxelNumber(ctx: CanvasRenderingContext2D, text: string, cx: number, cy: number, maxW: number, dim: boolean): void {
  let cols = 0;
  for (const ch of text) cols += (GLYPHS[ch]?.[0]?.length ?? 5) + 1;
  cols -= 1;
  const cell = Math.max(3, Math.min(20, Math.floor(maxW / cols)));
  let x = Math.round(cx - (cols * cell) / 2);
  const y0 = Math.round(cy - (7 * cell) / 2);
  const [base, light, dark] = dim ? ["#55727a", "#7c9aa2", "#2b4349"] : ["#ffd966", "#fff3b8", "#b9822a"];
  for (const ch of text) {
    const g = GLYPHS[ch];
    if (!g) continue;
    for (let r = 0; r < 7; r++) for (let c = 0; c < g[r]!.length; c++) if (g[r]![c] === "1") voxel(ctx, x + c * cell, y0 + r * cell, cell, base, light, dark);
    x += (g[0]!.length + 1) * cell;
  }
}

/** draws one screen face */
export function drawTowerScreen(ctx: CanvasRenderingContext2D, s: TowerScreen): void {
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#0b2430");
  bg.addColorStop(1, "#06141c");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  // the unlit LED matrix behind the figures
  ctx.fillStyle = "rgba(120, 190, 200, 0.07)";
  for (let y = 24; y < H - 12; y += 8) for (let x = 24; x < W - 12; x += 8) ctx.fillRect(x, y, 4, 4);
  // a gold frame made of cells
  for (let x = 0; x < W; x += 12) {
    voxel(ctx, x, 0, 12, "#d8b75f", "#f4dc92", "#8a6c22");
    voxel(ctx, x, H - 12, 12, "#d8b75f", "#f4dc92", "#8a6c22");
  }
  for (let y = 12; y < H - 12; y += 12) {
    voxel(ctx, 0, y, 12, "#d8b75f", "#f4dc92", "#8a6c22");
    voxel(ctx, W - 12, y, 12, "#d8b75f", "#f4dc92", "#8a6c22");
  }
  pixelText(ctx, s.title.toUpperCase(), W / 2, 92, 700, 14, "#7fe3ee", "#c9f8fc", "#2f8f9c");
  const dim = s.value === null;
  voxelNumber(ctx, dim ? "-" : numberFormat.format(s.value!), W / 2, 262, 660, dim);
  pixelText(ctx, s.footer.toUpperCase(), W / 2, 424, 560, 11, "#8fb6bd", "#c6dde0", "#4d747b");
}

export interface TowerHandle {
  group: THREE.Group;
  /** redraws the screens (all four share one texture) */
  show(s: TowerScreen): void;
  dispose(): void;
}

export function buildTower(site: { x0: number; z0: number }): TowerHandle {
  const group = new THREE.Group();
  const geos: THREE.BufferGeometry[] = [];
  const mats = new Map<string, THREE.Material>();
  const material = (color: number, glow: boolean): THREE.Material => {
    const key = `${color}${glow ? "g" : ""}`;
    let m = mats.get(key);
    if (!m) mats.set(key, (m = glow ? new THREE.MeshBasicMaterial({ color }) : new THREE.MeshLambertMaterial({ color })));
    return m;
  };
  const add = (g: THREE.BufferGeometry, color: number, glow: boolean, x: number, y: number, z: number): THREE.Mesh => {
    geos.push(g);
    const mesh = new THREE.Mesh(g, material(color, glow));
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };
  /** a box above the islet: y is the centre measured from the ground top (cell tops are at y=1) */
  const part = (w: number, h: number, d: number, color: number, x: number, y: number, z: number, glow = false) => add(new THREE.BoxGeometry(w, h, d), color, glow, x, y + 1, z);

  const STONE = 0x8d98a0, DARK = 0x2c3a40, CREAM = 0xe6dfc8, GOLD = 0xd8b75f, TEAL = 0x2f6f7a, WARM = 0xffe08a, CYAN = 0xbff6ff;

  // the islet reaches below the water line so its base stands out of the sea (ground top is y=1, water 0.85); a stone rim runs round it
  add(new THREE.BoxGeometry(TOWER.w + 0.2, 0.95, TOWER.d + 0.2), 0x7b7468, false, 0, 0.5, 0);
  add(new THREE.BoxGeometry(TOWER.w, 1.4, TOWER.d), 0x5a9a4a, false, 0, 0.3, 0);
  // the base, the hall and the steps
  part(4.4, 0.5, 5.6, DARK, 0, 0.25, 0);
  part(2.2, 0.25, 0.6, CREAM, 0, 0.12, 3.05);
  part(1.6, 0.4, 0.45, CREAM, 0, 0.2, 2.85);
  part(4.0, 3.3, 4.8, CREAM, 0, 2.15, 0);
  part(1.0, 1.7, 0.1, DARK, 0, 1.4, 2.43);
  part(1.3, 0.2, 0.16, GOLD, 0, 2.35, 2.43);
  for (const x of [-1.5, 1.5]) part(0.5, 0.9, 0.1, WARM, x, 2.1, 2.43, true);
  for (const s of [-1, 1]) for (const z of [-1.2, 0, 1.2]) part(0.1, 0.9, 0.5, WARM, s * 2.03, 2.2, z, true);
  part(4.3, 0.25, 5.1, GOLD, 0, 3.9, 0);
  // the shaft, with glowing slits, and its four corner buttresses
  part(3.6, 3.1, 4.2, STONE, 0, 5.55, 0);
  for (const x of [-0.9, 0, 0.9]) for (const s of [-1, 1]) part(0.28, 1.9, 0.1, CYAN, x, 5.6, s * 2.13, true);
  for (const z of [-1.2, 0, 1.2]) for (const s of [-1, 1]) part(0.1, 1.9, 0.28, CYAN, s * 1.83, 5.6, z, true);
  part(4.3, 0.25, 5.1, GOLD, 0, 7.2, 0);
  // the screen level: a dark block between gold trims and corner posts
  part(3.8, 2.8, 4.4, 0x0b2430, 0, 8.8, 0);
  part(4.0, 0.2, 4.6, GOLD, 0, 10.3, 0);
  for (const x of [-1.95, 1.95]) for (const z of [-2.25, 2.25]) part(0.3, 3.4, 0.3, DARK, x, 8.9, z);
  for (const x of [-1.95, 1.95]) for (const z of [-2.25, 2.25]) part(0.36, 0.2, 0.36, GOLD, x, 10.7, z);
  // the balcony and its posts
  part(4.9, 0.25, 5.6, GOLD, 0, 10.55, 0);
  for (let i = -2; i <= 2; i++) for (const z of [-2.65, 2.65]) part(0.16, 0.5, 0.16, GOLD, i * 0.95, 10.95, z);
  for (let i = -2; i <= 2; i++) for (const x of [-2.3, 2.3]) part(0.16, 0.5, 0.16, GOLD, x, 10.95, i * 1.15);
  // the lantern room and the roof
  part(2.3, 1.6, 2.7, CYAN, 0, 11.6, 0, true);
  for (const x of [-1.2, 1.2]) for (const z of [-1.4, 1.4]) part(0.22, 1.7, 0.22, DARK, x, 11.6, z);
  part(2.7, 0.2, 3.1, GOLD, 0, 12.5, 0);
  const roof = new THREE.ConeGeometry(2.1, 2.0, 4, 1).rotateY(Math.PI / 4).scale(0.95, 1, 1.1);
  add(roof, TEAL, false, 0, 14.6, 0);
  part(0.35, 0.35, 0.35, GOLD, 0, 14.85, 0);
  part(0.12, 1.3, 0.12, DARK, 0, 15.5, 0);
  part(0.9, 0.45, 0.05, GOLD, 0.5, 15.9, 0);
  part(0.3, 0.3, 0.3, WARM, 0, 16.3, 0, true);
  // the grounds: lamps at the front corners, bushes and flowers in the grass strips
  for (const x of [-1.9, 1.9]) {
    part(0.14, 1.0, 0.14, DARK, x, 0.5, 3.05);
    part(0.32, 0.32, 0.32, WARM, x, 1.15, 3.05, true);
  }
  for (const [x, z] of [[-2.1, -3.0], [2.1, -3.0], [-2.1, 0.2], [2.1, 0.2], [-2.1, 2.9], [2.1, 2.9]] as const) part(0.5, 0.45, 0.5, 0x3f8f3a, x, 0.22, z);
  for (const [x, z, c] of [[-1.5, 3.1, 0xf2a6c0], [1.4, 3.15, 0xffd54a], [-0.9, -3.1, 0xffd54a], [1.1, -3.1, 0xf2a6c0], [-2.1, -2.2, 0xffffff]] as const) part(0.12, 0.12, 0.12, c, x, 0.06, z);

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.magFilter = THREE.NearestFilter;
  const screenMat = new THREE.MeshBasicMaterial({ map: texture });
  const faces: Array<[number, number, number]> = [
    [0, 2.2 + 0.01, 0],
    [0, -2.2 - 0.01, Math.PI],
    [1.9 + 0.01, 0, Math.PI / 2],
    [-1.9 - 0.01, 0, -Math.PI / 2],
  ];
  const plane = new THREE.PlaneGeometry(3.4, 3.4 * (H / W));
  geos.push(plane);
  for (const [x, z, rot] of faces) {
    const m = new THREE.Mesh(plane, screenMat);
    m.position.set(x, 9.8, z);
    m.rotation.y = rot;
    group.add(m);
  }
  group.position.set(site.x0 + (TOWER.w - 1) / 2, 0, site.z0 + (TOWER.d - 1) / 2);

  let last = "";
  return {
    group,
    show(s) {
      const key = `${s.title}|${s.value}|${s.footer}`;
      if (key === last) return;
      last = key;
      drawTowerScreen(ctx, s);
      texture.needsUpdate = true;
    },
    dispose() {
      for (const g of geos) g.dispose();
      for (const m of mats.values()) m.dispose();
      screenMat.dispose();
      texture.dispose();
    },
  };
}
