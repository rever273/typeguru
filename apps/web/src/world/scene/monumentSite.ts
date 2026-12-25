import * as THREE from "three";
import { cellKey } from "@typeguru/core";
import { chunkRange, type Block, type BlockMap } from "./blockMap";
import { Construction, type Cell } from "../construction";

/** D168: the land kept for the shared monuments, and (2026-12-14) the machines at work by their newest blocks (drawn by construction.ts). */
export class MonumentSite {
  private readonly reservedCells = new Set<string>();
  private reservedLine: THREE.LineSegments | null = null;
  /** 2026-12-14: the machines at work by the newest monument blocks (construction.ts) */
  readonly machines = new Construction((block) => this.standBeside(block));
  private machineTimer: ReturnType<typeof setTimeout> | null = null;
  private machineAt = 0;
  /** the newest monument block the machines were sent to (block ids grow with time) */
  private machineNewest = 0;
  /** the bounds of the monument being built now (null: none); the machines work there only */
  private machineZone: { x0: number; z0: number; x1: number; z1: number } | null = null;
  private disposed = false;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly map: BlockMap,
    private readonly redraw: () => void,
  ) {}

  /** outlines the monuments' land with a dashed line at the level of the land's top, so nobody plans a build there */
  setReserved(runs: ReadonlyArray<readonly [number, number, number]>): void {
    this.reservedCells.clear();
    for (const [z, x0, x1] of runs) for (let x = x0; x <= x1; x++) this.reservedCells.add(`${x},${z}`);
    if (this.reservedLine) {
      this.scene.remove(this.reservedLine);
      this.reservedLine.geometry.dispose();
      (this.reservedLine.material as THREE.Material).dispose();
      this.reservedLine = null;
    }
    const h = 1.06;
    const pts: number[] = [];
    for (const key of this.reservedCells) {
      const [x, z] = key.split(",").map(Number) as [number, number];
      if (!this.reservedCells.has(`${x},${z - 1}`)) pts.push(x - 0.5, h, z - 0.5, x + 0.5, h, z - 0.5);
      if (!this.reservedCells.has(`${x},${z + 1}`)) pts.push(x - 0.5, h, z + 0.5, x + 0.5, h, z + 0.5);
      if (!this.reservedCells.has(`${x - 1},${z}`)) pts.push(x - 0.5, h, z - 0.5, x - 0.5, h, z + 0.5);
      if (!this.reservedCells.has(`${x + 1},${z}`)) pts.push(x + 0.5, h, z - 0.5, x + 0.5, h, z + 0.5);
    }
    if (pts.length === 0) return;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    this.reservedLine = new THREE.LineSegments(geometry, new THREE.LineDashedMaterial({ color: 0xb15cff, dashSize: 0.45, gapSize: 0.3 }));
    this.reservedLine.computeLineDistances();
    this.scene.add(this.reservedLine);
    this.redraw();
  }

  private inMachineZone(x: number, z: number): boolean {
    const m = this.machineZone;
    return !!m && x >= m.x0 && x <= m.x1 && z >= m.z0 && z <= m.z1 && this.reservedCells.has(`${x},${z}`);
  }

  /**
   * 2026-12-20 (owner: the cranes stayed by the finished Babel): the monument being built now, or null. When it changes the machines leave
   * the old one, and go to the newest blocks of the new one.
   */
  setZone(zone: { x0: number; z0: number; x1: number; z1: number } | null): void {
    const same = (a: typeof zone, b: typeof zone) => (a && b ? a.x0 === b.x0 && a.z0 === b.z0 && a.x1 === b.x1 && a.z1 === b.z1 : a === b);
    if (same(zone, this.machineZone)) return;
    this.machineZone = zone;
    this.machineNewest = 0;
    this.machines.leave();
    this.runMachines();
    this.fromNewest();
  }

  /** new blocks from the log: those on the land of the monument being built send the machines there */
  arrive(cells: readonly Cell[]): void {
    if (this.disposed) return;
    const monument = cells.filter((c) => this.inMachineZone(c.x, c.z) && this.map.has(c.x, c.y, c.z));
    if (monument.length === 0) return;
    for (const c of monument) this.machineNewest = Math.max(this.machineNewest, this.map.cells.get(cellKey(c.x, c.y, c.z))?.id ?? 0);
    this.machines.arrive(monument, performance.now());
    this.runMachines();
  }

  /**
   * the machines go to the monument's newest loaded blocks: when the page opens, and when newer blocks than theirs come into the loaded
   * area (the page opened where the monument was built earlier, the active part loads later)
   */
  fromNewest(): void {
    if (this.disposed || this.reservedCells.size === 0 || !this.machineZone) return;
    const newest: Block[] = [];
    const m = this.machineZone;
    for (const b of this.map.ofChunks(chunkRange(m.x0, m.x1, m.z0, m.z1))) {
      if (!this.inMachineZone(b.x, b.z)) continue;
      newest.push(b);
      if (newest.length > 64) {
        newest.sort((a, b) => b.id - a.id);
        newest.length = 32;
      }
    }
    newest.sort((a, b) => a.id - b.id);
    const latest = newest[newest.length - 1]?.id ?? 0;
    if (latest <= this.machineNewest) return;
    this.machineNewest = latest;
    this.machines.arrive(newest.slice(-32), performance.now());
    this.runMachines();
  }

  /** the fades on a short timer of their own (so in either look), then a wake-up when a machine is due to leave */
  private runMachines = (): void => {
    if (this.machineTimer) clearTimeout(this.machineTimer);
    this.machineTimer = null;
    if (this.disposed) return;
    const now = performance.now();
    const dt = this.machineAt ? Math.min(0.1, (now - this.machineAt) / 1000) : 0;
    this.machineAt = now;
    const wait = this.machines.step(now, dt);
    this.redraw();
    if (wait === null) this.machineAt = 0;
    else this.machineTimer = setTimeout(this.runMachines, wait);
    if (wait !== null && wait > 33) this.machineAt = 0;
  };

  /**
   * where a machine stands by a block, or null when there is no room: a column near the block, close to its height, with the machine's whole
   * volume free of blocks (2026-12-15, owner: a crane inside the rooms of a monument was cut through by the walls). A crane needs the
   * strip from its back one cell behind it to the hook above the block, up to the block's height; a cart a cell of room on each side.
   */
  private standBeside(block: Cell): Cell | null {
    const crane = block.y > 1;
    let best: Cell | null = null;
    let bestScore = Infinity;
    const R = 5;
    for (let dz = -R; dz <= R; dz++)
      for (let dx = -R; dx <= R; dx++) {
        if (!dx && !dz) continue;
        const x = block.x + dx, z = block.z + dz;
        for (let y = block.y + 1; y >= Math.max(0, block.y - 2); y--) {
          if (!this.map.has(x, y, z)) continue;
          const at = { x, y: y + 1, z };
          const score = Math.hypot(dx, dz) + Math.abs(at.y - block.y) * 0.7;
          if (score < bestScore && this.roomFor(at, block, crane)) {
            bestScore = score;
            best = at;
          }
          break;
        }
      }
    return best;
  }

  /** the volume of a machine standing at `at` and working on `block` holds no block */
  private roomFor(at: Cell, block: Cell, crane: boolean): boolean {
    const dx = block.x - at.x, dz = block.z - at.z;
    const len = Math.max(Math.abs(dx), Math.abs(dz));
    const top = crane ? Math.max(at.y + 1, block.y + 1) : at.y + 1;
    // the cells under the crane's frame and rope, from its back (one behind) to the cell over the block, and a cell either side of a cart
    const sx = Math.sign(dx) || 0, sz = Math.sign(dz) || 0;
    for (let i = -1; i <= len; i++) {
      const x = at.x + Math.round((dx * i) / Math.max(1, len)), z = at.z + Math.round((dz * i) / Math.max(1, len));
      const over = i === len;
      for (let y = over ? block.y + 1 : at.y; y <= top; y++) if (this.map.has(x, y, z)) return false;
      if (!crane && i >= 0 && i <= 1) for (let y = at.y; y <= at.y + 1; y++) if (this.map.has(x + sz, y, z - sx) || this.map.has(x - sz, y, z + sx)) return false;
    }
    return true;
  }

  dispose(): void {
    this.disposed = true;
    if (this.machineTimer) clearTimeout(this.machineTimer);
    this.machines.dispose();
  }
}
