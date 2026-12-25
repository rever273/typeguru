import { chunkKey, WORLD } from "@typeguru/core";
import { REGION } from "./blockMap";
import { Growth, STRAY } from "../growth";
import type { ViewCamera } from "./viewCamera";
import { chunksWithin } from "../viewChunks";

/** The chunks whose content the page knows, and how those just loaded build themselves block by block (2026-12-23, growth.ts). */

/** the clock of appearing blocks, in seconds, always above 0 */
const growClock = (): number => performance.now() / 1000 + 10;

export class LoadedChunks {
  private readonly growth = new Growth();
  private readonly known = new Set<string>();
  /** counts the changes of the known chunks */
  private version = 0;
  /** the view and the chunks the edges were last looked at for */
  private edgesSeen = "";

  /** `appear`: its blocks come one by one, else they stand at once */
  set(cx: number, cz: number, known: boolean, appear: boolean): void {
    const key = chunkKey(cx, cz);
    this.version++;
    if (!known) {
      this.known.delete(key);
      this.growth.forget(cx, cz);
    } else if (!this.known.has(key)) {
      this.known.add(key);
      if (appear) this.growth.arrive(cx, cz, growClock());
      else this.growth.settle(cx, cz);
    }
  }

  /**
   * the chunks whose meshes are built since the last frame begin to appear; true while something is still appearing. `real`, `columns`: the
   * views that are wanted; `dirty`, `farDirty`: their groups and regions that wait for a rebuild; `animated`: blocks appear one by one
   */
  step(view: ViewCamera, real: boolean, columns: boolean, dirty: ReadonlySet<string>, farDirty: ReadonlySet<string>, animated: boolean): boolean {
    let waiting: Set<string> | null = null;
    // the edges matter only where they are on the screen; looked at again when the view or the loaded ground changed
    const c = view.camera;
    const seen = `${c.position.x},${c.position.y},${c.position.z},${c.zoom},${c.right},${this.version}`;
    if (seen !== this.edgesSeen && animated) {
      this.edgesSeen = seen;
      const near = chunksWithin([...view.corners(1), ...view.corners(WORLD.maxY)], STRAY);
      this.growth.look(growClock(), near.some(([cx, cz]) => !this.known.has(chunkKey(cx, cz))));
    }
    return this.growth.step(growClock(), (cx, cz) => {
      const region = `${Math.floor((cx * WORLD.chunk) / REGION)}:${Math.floor((cz * WORLD.chunk) / REGION)}`;
      if (columns && farDirty.has(region)) return false;
      if (!real) return true;
      waiting ??= new Set([...dirty].map((group) => group.slice(group.indexOf("|") + 1)));
      return !waiting.has(region);
    });
  }

  /** some blocks are still on their way up */
  get rising(): boolean {
    return this.growth.waiting || this.growth.rising(growClock());
  }
  settleAll(): void {
    this.growth.settleAll();
  }
  dispose(): void {
    this.growth.dispose();
  }
}
