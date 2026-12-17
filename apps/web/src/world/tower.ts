import * as THREE from "three";
import { blockType, TOWER } from "@typeguru/core";
import { shapeGeometry } from "./shapes";
import { motionOf } from "./sky";
import { faceMaterial } from "./textures";

/**
 * TG_013 stage 11: the typing statistics tower. A fixed landmark built of catalog blocks on a small island; four screens show the site's practice figures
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
  /** hides the tower's own island where a block of land stands (`land(x, z)`: world cells at ground level) */
  ground(land: (x: number, z: number) => boolean): void;
  /** the same after a ground-level block at (x, z) came or went: only near the tower does anything change */
  groundEdited(x: number, z: number, land: (x: number, z: number) => boolean): void;
  dispose(): void;
}

export function buildTower(site: { x0: number; z0: number }): TowerHandle {
  const group = new THREE.Group();
  const meshes: THREE.InstancedMesh[] = [];
  // The tower is built of catalog blocks like any player's building (the same shapes and surfaces), one cell each, on a little island of
  // grass with a sandy shore. Cells are relative to the middle of the 5x7 footprint; the ground is at y = 0 (its top is y = 1), as in the world.
  const cells = new Map<string, Array<[number, number, number, number]>>();
  const put = (type: string, x: number, y: number, z: number, rot = 0) => {
    const list = cells.get(type) ?? [];
    list.push([x, y, z, rot]);
    cells.set(type, list);
  };
  /** the outer cells of a square layer from -r..r (x) and -r..r (z) */
  const ring = (y: number, r: number, type: (x: number, z: number) => string | null) => {
    for (let x = -r; x <= r; x++) for (let z = -r; z <= r; z++) {
      if (Math.abs(x) !== r && Math.abs(z) !== r) continue;
      const t = type(x, z);
      if (t) put(t, x, y, z);
    }
  };
  const half = { x: (TOWER.w - 1) / 2, z: (TOWER.d - 1) / 2 };
  // the island: grass on the footprint, sand on the ring round it; where players have built land, theirs is shown instead (ground())
  const island: Array<{ x: number; z: number; mesh?: THREE.InstancedMesh; i: number }> = [];
  for (let x = -half.x - 1; x <= half.x + 1; x++) for (let z = -half.z - 1; z <= half.z + 1; z++) {
    const type = Math.abs(x) <= half.x && Math.abs(z) <= half.z ? "grass" : "sand";
    island.push({ x, z, i: cells.get(type)?.length ?? 0 });
    put(type, x, 0, z);
  }
  const corner = (x: number, z: number) => Math.abs(x) === 2 && Math.abs(z) === 2;
  // a stone plinth; the steps at the front lead up to the hall's door
  ring(1, 2, () => "polished_stone");
  // the hall: cream walls between stone corners, a door at the front (+z) and a row of windows
  for (let y = 2; y <= 4; y++)
    ring(y, 2, (x, z) => (corner(x, z) ? "stone_bricks" : y === 2 && z === 2 && x === 0 ? null : y === 3 ? "window_white" : "plaster_cream"));
  put("door_wood", 0, 2, 2);
  ring(5, 2, () => "gold_block");
  // the shaft: stone with a column of windows up the middle of every side
  for (let y = 6; y <= 9; y++) ring(y, 2, (x, z) => (corner(x, z) ? "polished_stone" : x === 0 || z === 0 ? "window_white" : "stone_bricks"));
  ring(10, 2, () => "gold_block");
  // the screen level (the screens hang on its four sides), a gold cornice and battlements
  for (let y = 11; y <= 13; y++) ring(y, 2, (x, z) => (corner(x, z) ? "polished_stone" : "dark_concrete"));
  ring(14, 2, () => "gold_block");
  ring(15, 2, () => "battlement");
  // the lantern: white columns round a beacon, a slate cap and a spire
  ring(15, 1, (x, z) => (Math.abs(x) === 1 && Math.abs(z) === 1 ? "column_white" : "glass_block"));
  put("lighthouse_lamp", 0, 15, 0);
  for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z++) put("slate_tiles", x, 16, z);
  put("spire_slate", 0, 17, 0);
  // the grounds: steps up to the door between two lamps, a garden with a bench behind
  for (const x of [-1, 0, 1]) put("stairs_stone", x, 1, 3);
  for (const x of [-2, 2]) put("street_lamp", x, 1, 3);
  for (const x of [-2, 2]) put("bush", x, 1, -3);
  put("flowers_red", -1, 1, -3);
  put("flowers_yellow", 1, 1, -3);
  put("bench", 0, 1, -3, 2);

  const pose = new THREE.Object3D();
  const byType = new Map<string, THREE.InstancedMesh>();
  for (const [id, list] of cells) {
    const t = blockType(id);
    if (!t) continue;
    const materials = t.faces.map((f, i) => faceMaterial(f, false, motionOf(t.shape, i, f.p)));
    const mesh = new THREE.InstancedMesh(shapeGeometry(t), materials, list.length);
    list.forEach(([x, y, z, rot], i) => {
      pose.position.set(x, y, z);
      pose.rotation.set(0, (rot * Math.PI) / 2, 0);
      pose.updateMatrix();
      mesh.setMatrixAt(i, pose.matrix);
    });
    mesh.castShadow = mesh.receiveShadow = true;
    byType.set(id, mesh);
    meshes.push(mesh);
    group.add(mesh);
  }
  const geos: THREE.BufferGeometry[] = [];
  island.forEach((c) => (c.mesh = byType.get(Math.abs(c.x) <= half.x && Math.abs(c.z) <= half.z ? "grass" : "sand")));
  const cx = site.x0 + half.x, cz = site.z0 + half.z;
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  const shown = new THREE.Matrix4();
  const ground = (land: (x: number, z: number) => boolean) => {
    for (const c of island) {
      if (!c.mesh) continue;
      c.mesh.setMatrixAt(c.i, land(cx + c.x, cz + c.z) ? hidden : shown.makeTranslation(c.x, 0, c.z));
      c.mesh.instanceMatrix.needsUpdate = true;
    }
  };

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.magFilter = THREE.NearestFilter;
  const screenMat = new THREE.MeshBasicMaterial({ map: texture });
  // a screen on each side of the screen level (cells y 11..13: from 11 to 14), a little off the wall
  const faces: Array<[number, number, number]> = [
    [0, 2.52, 0],
    [0, -2.52, Math.PI],
    [2.52, 0, Math.PI / 2],
    [-2.52, 0, -Math.PI / 2],
  ];
  const plane = new THREE.PlaneGeometry(3.9, 3.9 * (H / W));
  geos.push(plane);
  for (const [x, z, rot] of faces) {
    const m = new THREE.Mesh(plane, screenMat);
    m.position.set(x, 12.5, z);
    m.rotation.y = rot;
    group.add(m);
  }
  group.position.set(cx, 0, cz);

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
    ground,
    groundEdited(x, z, land) {
      if (Math.abs(x - cx) <= half.x + 1 && Math.abs(z - cz) <= half.z + 1) ground(land);
    },
    dispose() {
      // block shapes and surfaces are shared with the world (shapes.ts, textures.ts): only the instance buffers are this tower's
      for (const m of meshes) m.dispose();
      for (const g of geos) g.dispose();
      screenMat.dispose();
      texture.dispose();
    },
  };
}
