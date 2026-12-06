import type { WorldChangeTuple, WorldChanges, WorldChunk, WorldChunks } from "@typeguru/contracts";
import { chunkKey, chunkOf, slotsClash, unpackChunk } from "@typeguru/core";

/**
 * Keeps the known part of TypeWorld in step with the server without re-reading whole chunks: a chunk is read once when it first comes into
 * view (a snapshot complete up to a revision), then only the actions after that revision are applied to it. A chunk that was read stays
 * known (and kept up to date by the actions) while the person looks elsewhere, so coming back costs no request; only when more than
 * MAX_CHUNKS are known, the farthest ones are forgotten. Every step is idempotent and ordered by revision, so a late or repeated answer
 * never brings back a removed block or removes a newer one.
 */

export interface SyncBlock {
  id: number;
  x: number;
  y: number;
  z: number;
  type: string;
  rot: number;
}
export interface MapSink {
  add(b: SyncBlock): void;
  remove(id: number): void;
  blocksInChunk(cx: number, cz: number): SyncBlock[];
}
export interface SyncApi {
  chunks(keys: ReadonlyArray<readonly [number, number]>): Promise<WorldChunks>;
  changes(since: number): Promise<WorldChanges>;
}

/** chunks per request (the server's maximum) */
const BATCH = 64;
/** known chunks at most (about the area of a 50×50-chunk world); beyond it the farthest from the view are forgotten */
export const MAX_CHUNKS = 2500;
export const POLL_FAST_MS = 8_000;
export const POLL_SLOW_MS = 30_000;
/** D152: ids of own builds shown before the server answered start here (far above any real block id, still a safe integer) */
export const PENDING_BASE = 2 ** 52;
export const isPendingId = (id: number): boolean => id >= PENDING_BASE;
const QUIET_MS = 120_000;

export class WorldSync {
  /** chunk key -> the revision it is complete up to */
  private readonly chunks = new Map<string, number>();
  private readonly loading = new Set<string>();
  /** chunks that failed to load (a limit or the network): tried again after a pause, not on every move of the view */
  private readonly failedAt = new Map<string, number>();
  /** blocks destroyed while this page was open: never drawn again */
  private readonly removed = new Set<number>();
  /** D144: blocks this page is about to remove (a removal waiting for its undo seconds): not drawn, whatever the server sends */
  private readonly hidden = new Set<number>();
  /** own blocks confirmed by the server but maybe not yet in a snapshot */
  private readonly own = new Map<number, SyncBlock>();
  /**
   * D152: own builds shown before the server answered (ids from PENDING_BASE up: newer than any real block, so the price rules see them
   * as the latest). A real block arriving in the same cell takes its place (it is this build confirmed, or somebody else's, which makes
   * this build fail); a snapshot keeps them.
   */
  private readonly pending = new Map<number, SyncBlock>();
  /** the poll cursor: every known chunk is complete up to at least this revision */
  since = 0;
  /** chunk requests made (for the measurements) */
  requests = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private interval = POLL_FAST_MS;
  private lastChange = Date.now();
  private stopped = true;
  private polling = false;

  constructor(
    private readonly sink: MapSink,
    private readonly api: SyncApi,
    private readonly onChanges: (c: WorldChanges) => void = () => {},
  ) {}

  get loadedChunks(): number {
    return this.chunks.size;
  }
  isLoaded = (cx: number, cz: number): boolean => this.chunks.has(chunkKey(cx, cz));

  applySnapshot(c: WorldChunk): void {
    const key = chunkKey(c.cx, c.cz);
    const have = this.chunks.get(key);
    if (have !== undefined && have >= c.revision) return;
    for (const b of this.sink.blocksInChunk(c.cx, c.cz)) this.sink.remove(b.id);
    for (const b of unpackChunk(c.cx, c.cz, c.types, c.data)) if (!this.removed.has(b.id) && !this.hidden.has(b.id)) this.sink.add(b);
    for (const b of this.own.values()) if (b.id > c.revision && chunkOf(b.x) === c.cx && chunkOf(b.z) === c.cz && !this.removed.has(b.id) && !this.hidden.has(b.id)) this.sink.add(b);
    for (const b of this.pending.values()) if (chunkOf(b.x) === c.cx && chunkOf(b.z) === c.cz && !this.sink.blocksInChunk(c.cx, c.cz).some((o) => o.x === b.x && o.y === b.y && o.z === b.z && slotsClash(o, b))) this.sink.add(b);
    this.chunks.set(key, c.revision);
    this.failedAt.delete(key);
    // the actions after this snapshot must reach this chunk too
    this.since = Math.min(this.since, c.revision);
  }

  private applyOne(ch: WorldChangeTuple): void {
    const [, kind, x, y, z, type, rot, blockId] = ch;
    if (kind === "destroy") {
      this.removed.add(blockId);
      this.own.delete(blockId);
      this.sink.remove(blockId);
    } else if (!this.removed.has(blockId) && !this.hidden.has(blockId)) {
      const b = { id: blockId, x, y, z, type, rot };
      this.dropPendingAt(b);
      this.sink.add(b);
    }
  }

  /** D152: shows an own build at once, before the server answered */
  addPending(b: SyncBlock): void {
    this.pending.set(b.id, b);
    this.sink.add(b);
  }
  /** the server answered (either way): the shown-early block goes; a confirmed build is then applied with its real id */
  dropPending(id: number): void {
    if (this.pending.delete(id)) this.sink.remove(id);
  }
  /** D154: only a pending block in the same place of the cell (decor on another wall stays) */
  private dropPendingAt(at: SyncBlock): void {
    for (const b of this.pending.values()) if (b.x === at.x && b.y === at.y && b.z === at.z && slotsClash(b, at)) this.dropPending(b.id);
  }

  /** D144: takes a block off this page until `unhide` or `forget` */
  hide(id: number): void {
    this.hidden.add(id);
    this.sink.remove(id);
  }
  /** brings a hidden block back, unless it was removed meanwhile or its chunk is no longer loaded */
  unhide(b: SyncBlock): void {
    if (!this.hidden.delete(b.id)) return;
    if (!this.removed.has(b.id) && this.isLoaded(chunkOf(b.x), chunkOf(b.z))) this.sink.add(b);
  }
  /** the removal went through: the block is gone for good */
  forget(id: number): void {
    this.hidden.delete(id);
  }

  /** an action of the log: applied to a known chunk once, in order */
  applyChange(ch: WorldChangeTuple): void {
    const key = chunkKey(chunkOf(ch[2]), chunkOf(ch[4]));
    const have = this.chunks.get(key);
    if (have === undefined || ch[0] <= have) return;
    this.applyOne(ch);
    this.chunks.set(key, ch[0]);
  }

  /** this page's own confirmed change: shown at once, while the chunk keeps waiting for the actions before it */
  applyOwn(ch: WorldChangeTuple): void {
    if (ch[1] === "build") this.own.set(ch[7], { id: ch[7], x: ch[2], y: ch[3], z: ch[4], type: ch[5], rot: ch[6] });
    this.applyOne(ch);
    this.bump();
  }

  /** loads the chunks of `keys` that are not known yet (nearest first, as given); forgets the farthest when too many are known */
  async ensure(keys: ReadonlyArray<readonly [number, number]>, centre: readonly [number, number] = keys[0] ?? [0, 0]): Promise<void> {
    const now = Date.now();
    const missing = keys.filter(([cx, cz]) => {
      const key = chunkKey(cx, cz);
      return !this.chunks.has(key) && !this.loading.has(key) && now - (this.failedAt.get(key) ?? 0) > 15_000;
    });
    for (let i = 0; i < missing.length; i += BATCH) {
      const part = missing.slice(i, i + BATCH);
      for (const [cx, cz] of part) this.loading.add(chunkKey(cx, cz));
      try {
        this.requests++;
        const res = await this.api.chunks(part);
        for (const c of res.chunks) this.applySnapshot(c);
      } catch (e) {
        for (const [cx, cz] of part) this.failedAt.set(chunkKey(cx, cz), Date.now());
        throw e;
      } finally {
        for (const [cx, cz] of part) this.loading.delete(chunkKey(cx, cz));
      }
    }
    this.trim(centre);
  }

  /** forgets the farthest known chunks beyond MAX_CHUNKS */
  private trim([ox, oz]: readonly [number, number]): void {
    if (this.chunks.size <= MAX_CHUNKS) return;
    const far = [...this.chunks.keys()]
      .map((key) => {
        const [cx, cz] = key.split(":").map(Number) as [number, number];
        return { key, cx, cz, d: (cx - ox) ** 2 + (cz - oz) ** 2 };
      })
      .sort((a, b) => b.d - a.d)
      .slice(0, this.chunks.size - MAX_CHUNKS);
    for (const { key, cx, cz } of far) {
      for (const b of this.sink.blocksInChunk(cx, cz)) this.sink.remove(b.id);
      this.chunks.delete(key);
    }
  }

  /** reloads every known chunk (after a long absence) */
  async reloadAll(): Promise<void> {
    const keys = [...this.chunks.keys()].map((k) => k.split(":").map(Number) as [number, number]);
    for (let i = 0; i < keys.length; i += BATCH) {
      this.requests++;
      const res = await this.api.chunks(keys.slice(i, i + BATCH));
      for (const c of res.chunks) {
        this.chunks.delete(chunkKey(c.cx, c.cz));
        this.applySnapshot(c);
      }
    }
  }

  async poll(): Promise<void> {
    if (this.polling) return;
    this.polling = true;
    try {
      const res = await this.api.changes(this.since);
      for (const ch of res.changes) this.applyChange(ch);
      if (res.changes.length) this.lastChange = Date.now();
      if (res.more) {
        // the cursor moves only when every known chunk was read again; a failed reload is tried again at the next poll
        await this.reloadAll();
        this.since = Math.max(this.since, res.revision);
      } else this.since = Math.max(this.since, res.revision);
      this.onChanges(res);
    } finally {
      this.polling = false;
    }
  }

  // ---------- the poll timer: only while the World page is open and visible ----------

  start(): void {
    this.stopped = false;
    document.addEventListener("visibilitychange", this.onVisibility);
    this.schedule();
  }
  stop(): void {
    this.stopped = true;
    document.removeEventListener("visibilitychange", this.onVisibility);
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
  /** back to the fast pace (the person is active) */
  bump(): void {
    this.lastChange = Date.now();
    this.interval = POLL_FAST_MS;
  }
  private schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.stopped || document.hidden) return;
    this.timer = setTimeout(this.tick, this.interval);
  }
  private tick = async (): Promise<void> => {
    this.timer = null;
    if (this.stopped || document.hidden) return;
    try {
      await this.poll();
    } catch {
      /* a failed poll is tried again at the next tick */
    }
    this.interval = Date.now() - this.lastChange > QUIET_MS ? POLL_SLOW_MS : POLL_FAST_MS;
    this.schedule();
  };
  private onVisibility = (): void => {
    if (document.hidden) {
      if (this.timer) clearTimeout(this.timer);
      this.timer = null;
    } else {
      this.bump();
      void this.tick();
    }
  };
}
