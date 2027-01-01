import * as THREE from "three";
import type { WorldBuildCelebration } from "@typeguru/contracts";
import { explorer } from "../explorer";
import type { Interactions } from "../interactions";

type Piece = { x: number; y: number; z: number; rot: number; type: string; drop?: number };

/**
 * TG_013 stage 10: a looked-at piece's small reaction to a click, the glow of a typed word and the celebrations of finished builds (drawn by
 * interactions.ts); frames are drawn only while one plays.
 */
export class ClickEffects {
  private readonly seen = new Set<string>();
  private fxFrame = 0;
  private fxLast = 0;
  private disposed = false;

  /** `suppress` takes a standing piece out of the scene while an animated copy of it plays */
  constructor(
    private readonly interactions: Interactions,
    private readonly reducedMotion: boolean,
    private readonly suppress: (piece: Piece, on: boolean) => void,
    private readonly redraw: () => void,
  ) {}

  private restoreSeen(): void {
    try {
      const ids: unknown = JSON.parse(sessionStorage.getItem("tg_world_seen_build_celebrations") ?? "[]");
      if (Array.isArray(ids)) {
        for (const id of ids.slice(-96)) if (typeof id === "string") this.seen.add(id);
      }
    } catch {
      // The in-memory set still works when tab storage is unavailable.
    }
  }

  /** false: the piece has no reaction, or it cannot play now */
  play(b: Piece): boolean {
    this.interactions.hooks.suppress ??= this.suppress;
    if (!this.interactions.play(b, this.reducedMotion)) return false;
    this.start();
    return true;
  }

  playBuild(event: WorldBuildCelebration, camera: THREE.Camera): void {
    if (this.seen.size === 0) this.restoreSeen();
    if (this.disposed || this.seen.has(event.id)) return;
    const view = new THREE.Vector3(event.x, event.y, event.z).project(camera);
    if (Math.abs(view.x) > 1.1 || Math.abs(view.y) > 1.1 || Math.abs(view.z) > 1) return;
    if (!this.interactions.playBuild(event.x, event.y, event.z, this.reducedMotion)) return;
    explorer.see("celebration");
    this.seen.add(event.id);
    if (this.seen.size > 96) {
      const oldest = this.seen.values().next().value;
      if (oldest) this.seen.delete(oldest);
    }
    try {
      sessionStorage.setItem("tg_world_seen_build_celebrations", JSON.stringify([...this.seen]));
    } catch {
      // A blocked storage write must not interrupt the effect.
    }
    this.start();
  }

  playDaily(p: { x: number; y: number; z: number }): void {
    if (this.disposed || this.reducedMotion) return;
    if (this.interactions.playBuild(p.x, p.y + 1, p.z, false, true)) this.start();
  }

  playWord(cells: readonly Piece[]): void {
    if (this.disposed || !this.interactions.playWord(cells, this.reducedMotion)) return;
    this.start();
  }

  /** a block went: what plays on it stops */
  removed(x: number, y: number, z: number): void {
    this.interactions.removed(x, y, z);
  }

  private start(): void {
    if (!this.fxFrame) {
      this.fxLast = performance.now();
      const step = (now: number) => {
        this.fxFrame = 0;
        const dt = Math.min(0.1, (now - this.fxLast) / 1000);
        this.fxLast = now;
        const more = this.interactions.update(dt);
        this.redraw();
        if (more && !this.disposed) this.fxFrame = requestAnimationFrame(step);
      };
      this.fxFrame = requestAnimationFrame(step);
    }
  }

  dispose(): void {
    this.disposed = true;
    if (this.fxFrame) cancelAnimationFrame(this.fxFrame);
    this.interactions.dispose();
  }
}
