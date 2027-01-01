// The screens of the statistics tower (tower.ts): the figure and its words in a voxel (LED-matrix) look on one canvas.

export interface TowerScreen {
  title: string;
  /** the figure, already a plain number; null draws the "unavailable" dash */
  value: number | null;
  footer: string;
}

const numberFormat = new Intl.NumberFormat("en");
export const SCREEN_W = 768;
export const SCREEN_H = 512;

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
export function voxel(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, base: string, light: string, dark: string): void {
  // a cell of two pixels has no room for edges: the dark one alone would be painted
  if (s < 3) {
    ctx.fillStyle = base;
    ctx.fillRect(x, y, s, s);
    return;
  }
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
  const bg = ctx.createLinearGradient(0, 0, 0, SCREEN_H);
  bg.addColorStop(0, "#0b2430");
  bg.addColorStop(1, "#06141c");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
  // the unlit LED matrix behind the figures
  ctx.fillStyle = "rgba(120, 190, 200, 0.07)";
  for (let y = 24; y < SCREEN_H - 12; y += 8) for (let x = 24; x < SCREEN_W - 12; x += 8) ctx.fillRect(x, y, 4, 4);
  // a gold frame made of cells
  for (let x = 0; x < SCREEN_W; x += 12) {
    voxel(ctx, x, 0, 12, "#d8b75f", "#f4dc92", "#8a6c22");
    voxel(ctx, x, SCREEN_H - 12, 12, "#d8b75f", "#f4dc92", "#8a6c22");
  }
  for (let y = 12; y < SCREEN_H - 12; y += 12) {
    voxel(ctx, 0, y, 12, "#d8b75f", "#f4dc92", "#8a6c22");
    voxel(ctx, SCREEN_W - 12, y, 12, "#d8b75f", "#f4dc92", "#8a6c22");
  }
  pixelText(ctx, s.title.toUpperCase(), SCREEN_W / 2, 92, 700, 14, "#7fe3ee", "#c9f8fc", "#2f8f9c");
  const dim = s.value === null;
  voxelNumber(ctx, dim ? "-" : numberFormat.format(s.value!), SCREEN_W / 2, 262, 660, dim);
  pixelText(ctx, s.footer.toUpperCase(), SCREEN_W / 2, 424, 560, 11, "#8fb6bd", "#c6dde0", "#4d747b");
}
