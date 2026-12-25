/** D145, D157: how long frames take on this device: the measurements of a lag report, and when the view moves too slowly. */

/** D157: keeps the newest 300 measurements */
const keepLast = (list: number[], value: number): void => {
  list.push(value);
  if (list.length > 300) list.splice(0, list.length - 300);
};

export class FramePace {
  /** D157: the latest measurements for a lag report (frame gaps while the view moves, the time to issue a frame, map rebuilds) */
  readonly perf = { gaps: [] as number[], renders: [] as number[], rebuilds: 0, rebuildMax: 0, slowSteps: 0 };
  /** times between frames while the view moves, to notice a device that cannot keep up */
  private frameGaps: number[] = [];
  /** D145: slow measuring windows in a row (one is not enough: loading chunks or a first shader can stall a few frames) */
  private slowWindows = 0;
  /** the previous frame rebuilt meshes: its time is not the device's usual speed */
  private lastHeavy = false;
  private lastFrame = 0;

  /**
   * a view that moves slower than about 20 frames a second on this device, in two measuring windows in a row (48 frames while the view,
   * the birds or the sea move, frames that rebuilt the map left out). `heavy`: this frame rebuilt meshes; `paced`: it was held back on
   * purpose; `watched`: there is something left to give up
   */
  slow(now: number, heavy: boolean, paced: boolean, watched: boolean): boolean {
    const gap = now - this.lastFrame;
    const measured = this.lastFrame > 0 && !this.lastHeavy && !paced && gap < 250;
    this.lastFrame = now;
    this.lastHeavy = heavy;
    if (measured) keepLast(this.perf.gaps, gap);
    if (!measured || !watched) return false;
    this.frameGaps.push(gap);
    if (this.frameGaps.length < 24) return false;
    const sorted = [...this.frameGaps].sort((a, b) => a - b);
    this.frameGaps = [];
    this.slowWindows = sorted[12]! > 50 ? this.slowWindows + 1 : 0;
    if (this.slowWindows < 2) return false;
    this.slowWindows = 0;
    this.perf.slowSteps++;
    return true;
  }
  /** the look changed: the measuring starts again */
  reset(): void {
    this.frameGaps = [];
    this.slowWindows = 0;
  }

  rebuilt(ms: number): void {
    this.perf.rebuilds++;
    this.perf.rebuildMax = Math.max(this.perf.rebuildMax, ms);
  }
  rendered(ms: number): void {
    keepLast(this.perf.renders, ms);
  }
}
