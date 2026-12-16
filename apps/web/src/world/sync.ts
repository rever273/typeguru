import { WORLD_TILE_CHUNKS, type WorldChangeTuple, type WorldChanges, type WorldChunk, type WorldChunks, type WorldTile, type WorldTileIndex } from "@typeguru/contracts";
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
  setChunkKnown?(cx: number, cz: number, known: boolean): void;
  /** gives a shown block another id in place (nothing is redrawn); false when it cannot */
  rekey?(from: number, to: number): boolean;
}
export interface SyncApi {
  chunks(keys: ReadonlyArray<readonly [number, number]>): Promise<WorldChunks>;
  changes(since: number): Promise<WorldChanges>;
  /**
   * 2026-12-07, the cacheable map: the keys of tiles, then each tile under its key (the browser and the edge keep it). When given, new ground
   * is read this way; `chunks` stays for the reload after a long absence.
   */
  tileIndex?(tiles: ReadonlyArray<readonly [number, number]>): Promise<WorldTileIndex>;
  tile?(tx: number, tz: number, key: string): Promise<WorldTile>;
}

/** chunks per request (the server's maximum) */
const BATCH = 64;
/** chunk requests in flight at once */
const PARALLEL = 3;
/** tile requests in flight at once (most come from the browser cache or the edge, not the database) */
const PARALLEL_TILES = 4;
/** tiles per key request (the server maximum) */
const TILES_PER_INDEX = 64;

/** runs the jobs, `n` at a time, in their order; the first failure is reported after all have run */
async function runParallel(jobs: ReadonlyArray<() => Promise<void>>, n: number): Promise<unknown> {
  let next = 0;
  let failure: unknown = null;
  const worker = async (): Promise<void> => {
    while (next < jobs.length) {
      try {
        await jobs[next++]!();
      } catch (e) {
        failure ??= e;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, jobs.length) }, worker));
  return failure;
}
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
  private readonly loading = new Map<string, Promise<void>>();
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
    this.sink.setChunkKnown?.(c.cx, c.cz, true);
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
  /**
   * the server stored a build exactly as it was shown: the shown block takes the real id in place, so the map is not rebuilt twice
   * (remove + add) for one block. Anything else (another place, type or turn) leaves it to dropPending + applyOwn.
   */
  confirmPending(pendingId: number, ch: WorldChangeTuple): void {
    const b = this.pending.get(pendingId);
    const [, kind, x, y, z, type, rot, blockId] = ch;
    if (!b || kind !== "build" || b.x !== x || b.y !== y || b.z !== z || b.type !== type || b.rot !== rot) return;
    if (this.removed.has(blockId) || this.hidden.has(blockId)) return;
    if (this.sink.rekey?.(pendingId, blockId)) this.pending.delete(pendingId);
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
    const waiting = new Set<Promise<void>>();
    const missing = keys.filter(([cx, cz]) => {
      const key = chunkKey(cx, cz);
      const pending = this.loading.get(key);
      if (pending) waiting.add(pending);
      return !this.chunks.has(key) && !pending && now - (this.failedAt.get(key) ?? 0) > 15_000;
    });
    if (missing.length) {
      const pending = this.loadMissing(missing).finally(() => {
        for (const [cx, cz] of missing) this.loading.delete(chunkKey(cx, cz));
      });
      for (const [cx, cz] of missing) this.loading.set(chunkKey(cx, cz), pending);
      waiting.add(pending);
    }
    await Promise.all(waiting);
    this.trim(centre);
  }

  private async loadMissing(missing: ReadonlyArray<readonly [number, number]>): Promise<void> {
    if (this.api.tileIndex && this.api.tile) {
      const failure = await this.loadTiles(missing);
      if (failure !== null) throw failure;
      return;
    }
    const parts: Array<ReadonlyArray<readonly [number, number]>> = [];
    for (let i = 0; i < missing.length; i += BATCH) parts.push(missing.slice(i, i + BATCH));
    // a few requests in flight at once (nearest parts first), each drawn as it lands: the view fills several times faster than one by one
    let next = 0;
    let failure: unknown = null;
    const worker = async (): Promise<void> => {
      while (next < parts.length) {
        const part = parts[next++]!;
        if (failure !== null) return;
        try {
          this.requests++;
          const res = await this.api.chunks(part);
          for (const c of res.chunks) this.applySnapshot(c);
        } catch (e) {
          for (const [cx, cz] of part) this.failedAt.set(chunkKey(cx, cz), Date.now());
          failure ??= e;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(PARALLEL, parts.length) }, worker));
    if (failure !== null) throw failure;
  }

  /**
   * reads the tiles holding the missing chunks: their keys in one request (sea tiles need nothing more), then the tiles a few at a time,
   * nearest first. A tile under the key just read is complete up to the key request's revision; a newer one (the server sent the page on)
   * up to its own. Only the missing chunks are applied. Returns the first failure (or null); a failed chunk waits for its pause.
   */
  private async loadTiles(missing: ReadonlyArray<readonly [number, number]>): Promise<unknown> {
    const T = WORLD_TILE_CHUNKS;
    const tiles = new Map<string, { tx: number; tz: number; chunks: Array<readonly [number, number]> }>();
    for (const [cx, cz] of missing) {
      const tx = Math.floor(cx / T);
      const tz = Math.floor(cz / T);
      const k = `${tx}:${tz}`;
      const t = tiles.get(k) ?? { tx, tz, chunks: [] };
      t.chunks.push([cx, cz]);
      tiles.set(k, t);
    }
    const list = [...tiles.values()];
    const failed = (chunks: ReadonlyArray<readonly [number, number]>) => {
      for (const [cx, cz] of chunks) this.failedAt.set(chunkKey(cx, cz), Date.now());
    };
    let failure: unknown = null;
    for (let i = 0; i < list.length; i += TILES_PER_INDEX) {
      const part = list.slice(i, i + TILES_PER_INDEX);
      let index: WorldTileIndex;
      try {
        this.requests++;
        index = await this.api.tileIndex!(part.map((t) => [t.tx, t.tz] as const));
      } catch (e) {
        for (const t of part) failed(t.chunks);
        failure ??= e;
        continue;
      }
      const keys = new Map(index.tiles.map(([tx, tz, key]) => [`${tx}:${tz}`, key]));
      // sea: nothing there up to the index's revision
      for (const t of part) if (!keys.has(`${t.tx}:${t.tz}`)) for (const [cx, cz] of t.chunks) this.applySnapshot({ cx, cz, revision: index.revision, types: [], data: [] });
      const jobs = part
        .filter((t) => keys.has(`${t.tx}:${t.tz}`))
        .map((t) => async () => {
          const key = keys.get(`${t.tx}:${t.tz}`)!;
          try {
            this.requests++;
            const tile = await this.api.tile!(t.tx, t.tz, key);
            const revision = tile.key === key ? Math.max(index.revision, tile.revision) : tile.revision;
            const want = new Set(t.chunks.map(([cx, cz]) => chunkKey(cx, cz)));
            for (const c of tile.chunks) if (want.has(chunkKey(c.cx, c.cz))) this.applySnapshot({ ...c, revision });
          } catch (e) {
            failed(t.chunks);
            throw e;
          }
        });
      const f = await runParallel(jobs, PARALLEL_TILES);
      failure ??= f;
    }
    return failure;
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
      this.sink.setChunkKnown?.(cx, cz, false);
    }
  }

  /** reloads every known chunk (after a long absence) */
  async reloadAll(): Promise<void> {
    const keys = [...this.chunks.keys()].map((k) => k.split(":").map(Number) as [number, number]);
    for (let i = 0; i < keys.length; i += BATCH) {
      this.requests++;
      const res = await this.api.chunks(keys.slice(i, i + BATCH));
      for (const c of res.chunks) {
        if (this.isLoaded(c.cx, c.cz)) this.applySnapshot(c);
      }
    }
  }

  async poll(): Promise<void> {
    if (this.polling) return;
    this.polling = true;
    try {
      const asked = this.since;
      const res = await this.api.changes(asked);
      // a snapshot that landed meanwhile (a slow tile) lowered the cursor below what this poll asked from: its chunk still needs the actions
      // between, so the cursor stays down and the next poll fetches them
      const lowered = this.since < asked;
      for (const ch of res.changes) this.applyChange(ch);
      if (res.changes.length) this.lastChange = Date.now();
      if (res.more) {
        await this.reloadAll();
        // A chunk loaded during the reload can still need older actions than the refreshed chunks.
        this.since = res.revision;
        for (const revision of this.chunks.values()) this.since = Math.min(this.since, revision);
      } else if (!lowered) this.since = Math.max(this.since, res.revision);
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
