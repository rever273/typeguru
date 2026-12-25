import * as THREE from "three";
import type { BlockMap } from "./blockMap";

/** Frames and glows over single cells: the person's newest block, others' new blocks, the wrong blocks of a plan and the stops of a recap. */

/** how long the frame of another person's new block stays */
const FLASH_MS = 7000;
let flashGeometry: THREE.EdgesGeometry | null = null;

export class CellMarks {
  private markBox: THREE.LineSegments | null = null;
  private flashes: Array<{ box: THREE.LineSegments; born: number }> = [];
  private flashTimer: ReturnType<typeof setTimeout> | null = null;
  private wrongMarks: THREE.Group | null = null;
  private wrongKey = "";
  private recapMarks: THREE.InstancedMesh | null = null;
  private recapFrame = 0;
  private recapDone: (() => void) | null = null;
  private disposed = false;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly map: BlockMap,
    private readonly reducedMotion: boolean,
    private readonly redraw: () => void,
  ) {}

  /** D168: a gold frame round one cell, seen through other blocks ("Look" opens the world at the person's newest monument block) */
  mark(cell: { x: number; y: number; z: number } | null): void {
    if (this.markBox) {
      this.scene.remove(this.markBox);
      this.markBox.geometry.dispose();
      (this.markBox.material as THREE.Material).dispose();
      this.markBox = null;
    }
    if (cell) {
      const box = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(1.08, 1.08, 1.08)),
        new THREE.LineBasicMaterial({ color: 0xffc83d, depthTest: false, transparent: true }),
      );
      box.position.set(cell.x, cell.y + 0.5, cell.z);
      box.renderOrder = 10;
      this.markBox = box;
      this.scene.add(box);
    }
    this.redraw();
  }

  /** another person's new block: a light-blue frame, seen through other blocks, fading out in a few seconds */
  flash(cell: { x: number; y: number; z: number }): void {
    if (this.disposed) return;
    flashGeometry ??= new THREE.EdgesGeometry(new THREE.BoxGeometry(1.06, 1.06, 1.06));
    const box = new THREE.LineSegments(flashGeometry, new THREE.LineBasicMaterial({ color: 0x6fd8ff, depthTest: false, transparent: true }));
    box.position.set(cell.x, cell.y + 0.5, cell.z);
    box.renderOrder = 9;
    this.scene.add(box);
    this.flashes.push({ box, born: performance.now() });
    this.redraw();
    if (!this.flashTimer) this.flashTimer = setTimeout(this.fadeFlashes, 100);
  }

  private fadeFlashes = (): void => {
    this.flashTimer = null;
    if (this.disposed) return;
    const now = performance.now();
    this.flashes = this.flashes.filter(({ box, born }) => {
      const left = 1 - (now - born) / FLASH_MS;
      const material = box.material as THREE.LineBasicMaterial;
      if (left <= 0) {
        this.scene.remove(box);
        material.dispose();
        return false;
      }
      // full light for the first half, then fading
      material.opacity = Math.min(1, left * 2);
      return true;
    });
    this.redraw();
    if (this.flashes.length > 0) this.flashTimer = setTimeout(this.fadeFlashes, 100);
  };

  /** red frames round the placed blocks a plan does not accept (the building guide): visible through walls, so a wrong block inside a roof or a wall is not hidden */
  setWrong(cells: ReadonlyArray<{ x: number; y: number; z: number }>): void {
    const shown = cells.slice(0, 80);
    const key = shown.map((c) => `${c.x},${c.y},${c.z}`).join(";");
    if (key === this.wrongKey) return;
    this.wrongKey = key;
    if (this.wrongMarks) {
      this.scene.remove(this.wrongMarks);
      this.wrongMarks.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
      this.wrongMarks = null;
    }
    if (shown.length) {
      const group = new THREE.Group();
      const box = new THREE.BoxGeometry(1.04, 1.04, 1.04);
      const fill = new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.3, depthTest: false, depthWrite: false });
      const line = new THREE.LineBasicMaterial({ color: 0xff3b30, depthTest: false, transparent: true });
      const edges = new THREE.EdgesGeometry(box);
      for (const c of shown) {
        const m = new THREE.Mesh(box, fill);
        m.position.set(c.x, c.y + 0.5, c.z);
        m.renderOrder = 30;
        const e = new THREE.LineSegments(edges, line);
        e.position.copy(m.position);
        e.renderOrder = 31;
        group.add(m, e);
      }
      this.scene.add(group);
      this.wrongMarks = group;
    }
    this.redraw();
  }

  /**
   * TG_013 stage 8: the gold marks of a recap stop over the blocks that still stand. Animated: two or three gentle pulses, then they go and
   * the promise resolves; with reduced motion a still outline stays until the next stop or clearRecap.
   */
  showRecap(cells: ReadonlyArray<readonly [number, number, number]>): Promise<void> {
    this.clearRecap();
    const standing = cells.filter(([x, y, z]) => this.map.blockAt(x, y, z));
    if (!standing.length) return Promise.resolve();
    const material = new THREE.MeshBasicMaterial({ color: 0xffd34d, transparent: true, opacity: this.reducedMotion ? 0.35 : 0, depthWrite: false });
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1.08, 1.08, 1.08), material, standing.length);
    const m = new THREE.Matrix4();
    standing.forEach(([x, y, z], i) => mesh.setMatrixAt(i, m.makeTranslation(x, y + 0.5, z)));
    mesh.frustumCulled = false;
    mesh.renderOrder = 6;
    this.recapMarks = mesh;
    this.scene.add(mesh);
    this.redraw();
    if (this.reducedMotion) return Promise.resolve();
    return new Promise((resolve) => {
      this.recapDone = resolve;
      const started = performance.now();
      const PULSE = 1100;
      const PULSES = 3;
      const step = (now: number) => {
        this.recapFrame = 0;
        const k = (now - started) / PULSE;
        if (k >= PULSES || this.disposed) {
          this.clearRecap();
          return;
        }
        material.opacity = 0.5 * Math.sin(Math.PI * (k % 1)) ** 2;
        this.redraw();
        this.recapFrame = requestAnimationFrame(step);
      };
      this.recapFrame = requestAnimationFrame(step);
    });
  }

  clearRecap(): void {
    if (this.recapFrame) cancelAnimationFrame(this.recapFrame);
    this.recapFrame = 0;
    if (this.recapMarks) {
      this.scene.remove(this.recapMarks);
      this.recapMarks.geometry.dispose();
      (this.recapMarks.material as THREE.Material).dispose();
      this.recapMarks.dispose();
      this.recapMarks = null;
      this.redraw();
    }
    const done = this.recapDone;
    this.recapDone = null;
    done?.();
  }

  dispose(): void {
    this.disposed = true;
    if (this.flashTimer) clearTimeout(this.flashTimer);
    this.clearRecap();
    this.setWrong([]);
    for (const { box } of this.flashes) (box.material as THREE.Material).dispose();
    this.flashes = [];
    this.mark(null);
  }
}
