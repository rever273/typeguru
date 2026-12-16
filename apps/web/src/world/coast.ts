import { blockType, chunkKey, chunkOf, WORLD } from "@typeguru/core";

const CHUNK = WORLD.chunk;
export const CHUNK_CELLS = CHUNK;
const SHALLOWS = 3;
const OPEN_WATER = 12;
/** D165: the open sea darkens over this many cells from the shore; a change of land repaints the chunks this far around */
export const DEEP = 32;
const REACH = Math.ceil(DEEP / CHUNK);
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

/** One texel per world cell, with room around the largest loaded camera window: red = shallows, green = surf, blue = nearness to land (D165). */
// 2026-12-13: the far view loads up to 48 chunks a side (engine.ts visibleChunks): the shallows of every loaded island stay smooth
export const COAST_SIZE = 52 * CHUNK;

/** D165: the far sea, one texel per chunk: the distance to the nearest chunk with land, in cells / FAR_STEP (255 = far out or unknown) */
export const FAR_SIZE = 64;
export const FAR_STEP = 2;
const FAR_EVERY_MS = 300;

/** The placement rules also count bridges and boats as land, but water flows around them. */
export const isCoastLand = (y: number, type: string): boolean => y === 0 && blockType(type)?.cat === "terrain";

type Chunk = readonly [number, number];
const wrap = (n: number): number => ((n % CHUNK) + CHUNK) % CHUNK;

export class CoastMask {
  readonly data = new Uint8Array(COAST_SIZE * COAST_SIZE * 4);
  x = -COAST_SIZE / 2;
  z = -COAST_SIZE / 2;
  private readonly land = new Map<string, Set<number>>();
  private readonly known = new Set<string>();
  private readonly dirty = new Map<string, Chunk>();
  private changed = false;
  /** D165: the distance field of the far sea, its west/north edge in cells, and every chunk seen with land (kept while unloaded) */
  readonly far = new Uint8Array(FAR_SIZE * FAR_SIZE).fill(255);
  farX = -(FAR_SIZE / 2) * CHUNK;
  farZ = -(FAR_SIZE / 2) * CHUNK;
  /** the west/north edge the far field was last painted for: the water draws it there until the repaint after a move (no jump) */
  farDataX = this.farX;
  farDataZ = this.farZ;
  private readonly landChunks = new Set<string>();
  private farDirty = false;
  private farAt = -Infinity;

  setLand(x: number, z: number, present: boolean): void {
    const cx = chunkOf(x), cz = chunkOf(z);
    const key = chunkKey(cx, cz);
    const cell = wrap(z) * CHUNK + wrap(x);
    let cells = this.land.get(key);
    if (present === Boolean(cells?.has(cell))) return;
    if (present) {
      if (!cells) this.land.set(key, (cells = new Set()));
      cells.add(cell);
      if (!this.landChunks.has(key)) {
        this.landChunks.add(key);
        this.farDirty = true;
      }
    } else {
      cells!.delete(cell);
      if (!cells!.size) {
        this.land.delete(key);
        this.farDirty = true;
      }
    }
    this.invalidate(cx, cz);
  }

  isKnown(x: number, z: number): boolean {
    return this.known.has(chunkKey(chunkOf(x), chunkOf(z)));
  }

  setKnown(cx: number, cz: number, known: boolean): void {
    const key = chunkKey(cx, cz);
    if (known === this.known.has(key)) return;
    if (known) this.known.add(key);
    else this.known.delete(key);
    // Open sea tiles only affect the mask if a tile within reach contains land.
    for (let dz = -REACH; dz <= REACH; dz++) for (let dx = -REACH; dx <= REACH; dx++) {
      if (this.land.has(chunkKey(cx + dx, cz + dz))) this.invalidate(cx + dx, cz + dz);
    }
  }

  center(x: number, z: number): void {
    const farX = (chunkOf(x) - FAR_SIZE / 2) * CHUNK, farZ = (chunkOf(z) - FAR_SIZE / 2) * CHUNK;
    if (Math.abs(farX - this.farX) > 4 * CHUNK || Math.abs(farZ - this.farZ) > 4 * CHUNK) {
      this.farX = farX;
      this.farZ = farZ;
      this.farDirty = true;
    }
    const half = COAST_SIZE / 2;
    if (Math.abs(x - this.x - half) < CHUNK && Math.abs(z - this.z - half) < CHUNK) return;
    const oldX = this.x, oldZ = this.z;
    this.x = chunkOf(x) * CHUNK - half;
    this.z = chunkOf(z) * CHUNK - half;
    this.shift(this.x - oldX, this.z - oldZ);
    this.changed = true;
    for (const [key, [cx, cz]] of this.dirty) {
      if (!this.contains(cx * CHUNK, cz * CHUNK)) this.dirty.delete(key);
    }
    for (const key of this.land.keys()) {
      const [cx, cz] = key.split(":").map(Number) as [number, number];
      this.invalidate(cx, cz, [oldX, oldZ]);
    }
  }

  private shift(dx: number, dz: number): void {
    const width = (COAST_SIZE - Math.abs(dx)) * 4;
    const height = COAST_SIZE - Math.abs(dz);
    if (width <= 0 || height <= 0) {
      this.data.fill(0);
      return;
    }
    const stride = COAST_SIZE * 4;
    const fromX = Math.max(0, dx) * 4, toX = Math.max(0, -dx) * 4;
    const fromZ = Math.max(0, dz), toZ = Math.max(0, -dz);
    // Copy bottom-up when the destination rows follow the source rows.
    for (let i = 0; i < height; i++) {
      const row = dz < 0 ? height - i - 1 : i;
      const source = (fromZ + row) * stride + fromX;
      const dest = (toZ + row) * stride;
      this.data.copyWithin(dest + toX, source, source + width);
      this.data.fill(0, dest, dest + toX);
      this.data.fill(0, dest + toX + width, dest + stride);
    }
    this.data.fill(0, 0, toZ * stride);
    this.data.fill(0, (toZ + height) * stride);
  }

  private contains(x: number, z: number, originX = this.x, originZ = this.z): boolean {
    return x >= originX && x < originX + COAST_SIZE && z >= originZ && z < originZ + COAST_SIZE;
  }

  private invalidate(cx: number, cz: number, previous?: Chunk): void {
    for (let dz = -REACH; dz <= REACH; dz++) for (let dx = -REACH; dx <= REACH; dx++) {
      const x = cx + dx, z = cz + dz;
      if (this.contains(x * CHUNK, z * CHUNK) && (!previous || !this.contains(x * CHUNK, z * CHUNK, ...previous)))
        this.dirty.set(chunkKey(x, z), [x, z]);
    }
  }

  /** D165: open sea for sea life: every chunk around is loaded and no land lies within `radius` cells */
  isOpenSea(x: number, z: number, radius: number): boolean {
    for (let cz = chunkOf(z - radius); cz <= chunkOf(z + radius); cz++) for (let cx = chunkOf(x - radius); cx <= chunkOf(x + radius); cx++) {
      if (!this.known.has(chunkKey(cx, cz))) return false;
    }
    for (let dz = -radius; dz <= radius; dz++) for (let dx = -radius; dx <= radius; dx++) {
      if (dx * dx + dz * dz > radius * radius) continue;
      const wx = x + dx, wz = z + dz;
      if (this.land.get(chunkKey(chunkOf(wx), chunkOf(wz)))?.has(wrap(wz) * CHUNK + wrap(wx))) return false;
    }
    return true;
  }

  /** Limit CPU work per frame when several snapshots arrive together. */
  update(budgetMs = 3): { changed: boolean; pending: boolean } {
    const started = performance.now();
    // the far sea changes slowly: at most every FAR_EVERY_MS while chunks stream in (Infinity: now, as in tests)
    if (this.farDirty && (budgetMs === Infinity || started - this.farAt >= FAR_EVERY_MS)) {
      this.paintFar();
      this.farAt = started;
      this.farDirty = false;
      this.changed = true;
    }
    for (const [key, [cx, cz]] of this.dirty) {
      this.paint(cx * CHUNK, cz * CHUNK);
      this.dirty.delete(key);
      this.changed = true;
      if (performance.now() - started >= budgetMs) break;
    }
    const changed = this.changed;
    this.changed = false;
    return { changed, pending: this.dirty.size > 0 || this.farDirty };
  }

  /**
   * D165: the far sea by chunks. A chunk that lost its land while loaded is forgotten; one unloaded with land is remembered, so the
   * sea does not turn deep next to an island just because it went out of the view.
   */
  private paintFar(): void {
    for (const key of this.landChunks) if (this.known.has(key) && !this.land.has(key)) this.landChunks.delete(key);
    const n = FAR_SIZE, cx0 = this.farX / CHUNK, cz0 = this.farZ / CHUNK;
    // a true (Euclidean) distance, by the separable squared-distance transform over the window and its reach around: land beyond
    // the window still counts, and a chamfer distance would leave creases that show as light streaks across a dark sea
    const reach = Math.ceil((255 * FAR_STEP) / CHUNK) + 1;
    const m = n + 2 * reach;
    const g = new Float64Array(m * m).fill(1e12);
    for (const key of this.landChunks) {
      const [cx, cz] = key.split(":").map(Number) as [number, number];
      const i = cx - cx0 + reach, j = cz - cz0 + reach;
      if (i >= 0 && i < m && j >= 0 && j < m) g[j * m + i] = 0;
    }
    const line = new Float64Array(m), out = new Float64Array(m);
    for (let j = 0; j < m; j++) {
      for (let i = 0; i < m; i++) line[i] = g[j * m + i]!;
      edt(line, out, m);
      for (let i = 0; i < m; i++) g[j * m + i] = out[i]!;
    }
    for (let i = 0; i < m; i++) {
      for (let j = 0; j < m; j++) line[j] = g[j * m + i]!;
      edt(line, out, m);
      for (let j = 0; j < m; j++) g[j * m + i] = out[j]!;
    }
    const d = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) d[j * n + i] = Math.sqrt(g[(j + reach) * m + i + reach]!);
    // chunk centre to chunk centre, less half a chunk: about the distance from the nearest edge of the land's chunk
    for (let k = 0; k < n * n; k++) this.far[k] = Math.min(255, Math.round(Math.max(0, d[k]! * CHUNK - CHUNK / 2) / FAR_STEP));
    this.farDataX = this.farX;
    this.farDataZ = this.farZ;
  }

  private paint(x0: number, z0: number): void {
    const pad = Math.max(SHALLOWS + OPEN_WATER, DEEP);
    const size = CHUNK + pad * 2;
    const cells = new Uint8Array(size * size);
    const at = (x: number, z: number) => cells[(z + pad) * size + x + pad];
    // chunk by chunk (one lookup each, not one per cell): 1 = loaded water, 2 = land
    for (let cz = chunkOf(z0 - pad); cz <= chunkOf(z0 + CHUNK + pad - 1); cz++) for (let cx = chunkOf(x0 - pad); cx <= chunkOf(x0 + CHUNK + pad - 1); cx++) {
      const key = chunkKey(cx, cz);
      const fx = Math.max(cx * CHUNK, x0 - pad), tx = Math.min(cx * CHUNK + CHUNK, x0 + CHUNK + pad);
      const fz = Math.max(cz * CHUNK, z0 - pad), tz = Math.min(cz * CHUNK + CHUNK, z0 + CHUNK + pad);
      if (this.known.has(key)) for (let wz = fz; wz < tz; wz++) cells.fill(1, (wz - z0 + pad) * size + fx - x0 + pad, (wz - z0 + pad) * size + tx - x0 + pad);
      const land = this.land.get(key);
      if (land) for (const cell of land) {
        const wx = cx * CHUNK + (cell % CHUNK), wz = cz * CHUNK + Math.floor(cell / CHUNK);
        if (wx >= fx && wx < tx && wz >= fz && wz < tz) cells[(wz - z0 + pad) * size + wx - x0 + pad] = 2;
      }
    }
    const offset = (x: number, z: number) => ((z0 - this.z + z) * COAST_SIZE + x0 - this.x + x) * 4;
    for (let z = 0; z < CHUNK; z++) {
      const start = offset(0, z);
      this.data.fill(0, start, start + CHUNK * 4);
    }
    for (let z = -SHALLOWS; z < CHUNK + SHALLOWS; z++) for (let x = -SHALLOWS; x < CHUNK + SHALLOWS; x++) {
      if (at(x, z) !== 2) continue;
      for (const [dx, dz] of SIDES) {
        if (at(x + dx, z + dz) !== 1) continue;
        let open = true;
        for (let step = 2; step <= OPEN_WATER; step++) open &&= at(x + dx * step, z + dz * step) === 1;
        for (let j = Math.max(0, z - SHALLOWS); j < Math.min(CHUNK, z + SHALLOWS + 1); j++) {
          for (let i = Math.max(0, x - SHALLOWS); i < Math.min(CHUNK, x + SHALLOWS + 1); i++) {
            if (!at(i, j)) continue;
            const normal = (i - x) * dx + (j - z) * dz - 0.5;
            const tangent = (i - x) * dz - (j - z) * dx;
            const distance = Math.hypot(normal, Math.max(0, Math.abs(tangent) - 0.5));
            const strength = Math.max(0, Math.round(255 * (1 - distance / SHALLOWS)));
            const index = offset(i, j);
            this.data[index] = Math.max(this.data[index]!, strength);
            if (open && (normal >= 0 || at(i, j) === 2)) this.data[index + 1] = Math.max(this.data[index + 1]!, strength);
          }
        }
      }
    }
    // D165: a chamfer distance to the nearest land over the padded window, two passes; blue falls from 255 at the shore to 0 at DEEP
    const far = new Float32Array(size * size).fill(DEEP + 1);
    for (let i = 0; i < cells.length; i++) if (cells[i] === 2) far[i] = 0;
    const D = Math.SQRT2;
    for (let z = 0; z < size; z++) for (let x = 0; x < size; x++) {
      const i = z * size + x;
      let d = far[i]!;
      if (x > 0) d = Math.min(d, far[i - 1]! + 1);
      if (z > 0) {
        d = Math.min(d, far[i - size]! + 1);
        if (x > 0) d = Math.min(d, far[i - size - 1]! + D);
        if (x < size - 1) d = Math.min(d, far[i - size + 1]! + D);
      }
      far[i] = d;
    }
    for (let z = size - 1; z >= 0; z--) for (let x = size - 1; x >= 0; x--) {
      const i = z * size + x;
      let d = far[i]!;
      if (x < size - 1) d = Math.min(d, far[i + 1]! + 1);
      if (z < size - 1) {
        d = Math.min(d, far[i + size]! + 1);
        if (x < size - 1) d = Math.min(d, far[i + size + 1]! + D);
        if (x > 0) d = Math.min(d, far[i + size - 1]! + D);
      }
      far[i] = d;
    }
    for (let z = 0; z < CHUNK; z++) for (let x = 0; x < CHUNK; x++) {
      const d = far[(z + pad) * size + x + pad]!;
      this.data[offset(x, z) + 2] = Math.max(0, Math.round(255 * (1 - d / DEEP)));
      // alpha: painted (a strip the window just moved over waits for its paint; the water uses the far field there meanwhile)
      this.data[offset(x, z) + 3] = 255;
    }
  }
}

/** the 1-D squared Euclidean distance transform (Felzenszwalb and Huttenlocher): out[q] = min over p of f[p] + (q - p)^2 */
function edt(f: Float64Array, out: Float64Array, n: number): void {
  const v = new Int32Array(n);
  const z = new Float64Array(n + 1);
  let k = 0;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s = (f[q]! + q * q - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!);
    while (s <= z[k]!) {
      k--;
      s = (f[q]! + q * q - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1]! < q) k++;
    out[q] = (q - v[k]!) * (q - v[k]!) + f[v[k]!]!;
  }
}
