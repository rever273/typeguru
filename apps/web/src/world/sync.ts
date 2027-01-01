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
interface MapSink {
  add(b: SyncBlock): void;
  remove(id: number): void;
  blocksInChunk(cx: number, cz: number): SyncBlock[];
  /** `kept`: drawn from this browser's own copy, on a reload: shown at once, without its appearing block by block */
  setChunkKnown?(cx: number, cz: number, known: boolean, kept?: boolean): void;
  readonly blockCount?: number;
  /** gives a shown block another id in place (nothing is redrawn); false when it cannot */
  rekey?(from: number, to: number): boolean;
}
interface SyncApi {
  chunks(keys: ReadonlyArray<readonly [number, number]>): Promise<WorldChunks>;
  changes(since: number): Promise<WorldChanges>;
  /**
   * 2026-12-07, the cacheable map: the keys of tiles, then each tile under its key (the browser and the edge keep it). When given, new ground
   * is read this way; `chunks` stays for the reload after a long absence.
   */
  tileIndex?(tiles: ReadonlyArray<readonly [number, number]>): Promise<WorldTileIndex>;
  tile?(tx: number, tz: number, key: string): Promise<WorldTile>;
  /** the same tile only when this browser still keeps it (no request leaves the device), else null */
  keptTile?(tx: number, tz: number, key: string): Promise<WorldTile | null>;
}
/** a tile and the key it was last read under */
export type TileKey = [tx: number, tz: number, key: string];

/** chunks per request (the server's maximum) */
const BATCH = 64;
/** chunk requests in flight at once */
const PARALLEL = 3;
/** tile requests in flight at once (most come from the browser cache or the edge, not the database) */
const PARALLEL_TILES = 8;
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
const MAX_CHUNKS = 2500;
/**
 * 2026-12-22: loaded blocks at most, so the page's memory follows the view and not the size of the world; a device that reports little memory
 * keeps fewer. Chunks of the view asked for are never forgotten for this (they would only be read again).
 */
const MAX_BLOCKS = typeof navigator !== "undefined" && (navigator as { deviceMemory?: number }).deviceMemory! <= 4 ? 250_000 : 600_000;
const POLL_FAST_MS = 8_000;
const POLL_SLOW_MS = 30_000;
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
  /** blocks destroyed while this page was open, by the action that removed them: not drawn again unless they are put back (D226) */
  private readonly removed = new Map<number, number>();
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
  /** blocks that came back (a refused removal) while an own build is shown in their place: drawn again if that build is refused */
  private readonly covered = new Map<number, SyncBlock>();
  /** the key each tile was last read under (what `warm` is given on the next visit) */
  private readonly tileKeys = new Map<string, string>();
  /** chunks drawn from the browser's own copy of a tile (its key), not known to be current yet: the next `ensure` settles them */
  private readonly warmed = new Map<string, string>();
  /** the poll cursor: every known chunk is complete up to at least this revision */
  since = 0;
  /** chunk requests made (for the measurements) */
  requests = 0;
  /** the number of the latest `ensure`: only it may trim, an earlier view's late answer would forget what is on screen now */
  private ensures = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private interval = POLL_FAST_MS;
  private lastChange = Date.now();
  private stopped = true;
  private polling = false;

  constructor(
    private readonly sink: MapSink,
    private readonly api: SyncApi,
    private readonly onChanges: (c: WorldChanges) => void = () => {},
    private readonly maxBlocks = MAX_BLOCKS,
  ) {}

  get loadedChunks(): number {
    return this.chunks.size;
  }
  isLoaded = (cx: number, cz: number): boolean => this.chunks.has(chunkKey(cx, cz));

  applySnapshot(c: WorldChunk): void {
    const key = chunkKey(c.cx, c.cz);
    const have = this.chunks.get(key);
    if (have !== undefined && have >= c.revision) return;
    const now = unpackChunk(c.cx, c.cz, c.types, c.data);
    // what stands there unchanged stays (nothing to draw again), the rest goes
    const same = new Map(now.map((b) => [b.id, b]));
    for (const b of this.sink.blocksInChunk(c.cx, c.cz)) {
      const n = same.get(b.id);
      if (!n || n.x !== b.x || n.y !== b.y || n.z !== b.z || n.type !== b.type || n.rot !== b.rot) this.sink.remove(b.id);
    }
    this.warmed.delete(key);
    for (const b of now) {
      // D226: a snapshot from after the removal that still has the block: it was put back under its old id
      if ((this.removed.get(b.id) ?? Infinity) <= c.revision) this.removed.delete(b.id);
      if (!this.removed.has(b.id) && !this.hidden.has(b.id)) this.sink.add(b);
    }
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
      this.removed.set(blockId, ch[0]);
      this.own.delete(blockId);
      this.sink.remove(blockId);
    } else {
      // D226: a removed block put back comes under its own old id (an ordinary build's block has the id of its action)
      if (ch[0] !== blockId) this.removed.delete(blockId);
      if (this.removed.has(blockId) || this.hidden.has(blockId)) return;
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
    const at = this.pending.get(id);
    if (!at) return;
    this.pending.delete(id);
    this.sink.remove(id);
    for (const b of this.covered.values()) {
      if (b.x !== at.x || b.y !== at.y || b.z !== at.z || !slotsClash(b, at)) continue;
      this.covered.delete(b.id);
      this.reveal(b);
    }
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
    for (const p of this.pending.values()) if (p.x === b.x && p.y === b.y && p.z === b.z && slotsClash(p, b)) return void this.covered.set(b.id, b);
    this.reveal(b);
  }
  private reveal(b: SyncBlock): void {
    if (!this.removed.has(b.id) && !this.hidden.has(b.id) && this.isLoaded(chunkOf(b.x), chunkOf(b.z))) this.sink.add(b);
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

  /**
   * Draws a view at once from the tiles this browser kept, before the server has said a word (a reload, 2026-12-22). They may be out of
   * date, so their chunks do not count as known: the next `ensure` asks for the current keys, a tile still under the same key is taken as it
   * is and a changed one is read again.
   */
  async warm(tiles: ReadonlyArray<TileKey>): Promise<number> {
    if (!this.api.keptTile) return 0;
    let drawn = 0;
    const jobs = tiles.map(([tx, tz, key]) => async () => {
      const tile = await this.api.keptTile!(tx, tz, key).catch(() => null);
      if (tile?.key !== key) return;
      for (const c of tile.chunks) {
        const k = chunkKey(c.cx, c.cz);
        if (this.chunks.has(k)) continue;
        for (const b of unpackChunk(c.cx, c.cz, c.types, c.data)) if (!this.removed.has(b.id) && !this.hidden.has(b.id)) this.sink.add(b);
        this.sink.setChunkKnown?.(c.cx, c.cz, true, true);
        this.warmed.set(k, key);
        drawn++;
      }
    });
    await runParallel(jobs, 16);
    return drawn;
  }
  /** the tiles of a view and the keys they were read under, for the next visit */
  keysOf(keys: ReadonlyArray<readonly [number, number]>): TileKey[] {
    const T = WORLD_TILE_CHUNKS;
    const out = new Map<string, TileKey>();
    for (const [cx, cz] of keys) {
      const [tx, tz] = [Math.floor(cx / T), Math.floor(cz / T)];
      const key = this.tileKeys.get(`${tx}:${tz}`);
      if (key) out.set(`${tx}:${tz}`, [tx, tz, key]);
    }
    return [...out.values()];
  }
  /** the poll cursor when the world's revision becomes known; ground read before that may be older */
  begin(revision: number): void {
    this.since = Math.min(revision, ...this.chunks.values());
  }

  /**
   * loads the chunks of `keys` that are not known yet (nearest first, as given); forgets the farthest when too many are known.
   * False: some of them are still not here (one that failed a moment ago is left alone, and is not counted as loaded).
   */
  async ensure(view: ReadonlyArray<readonly [number, number]>, centre: readonly [number, number] = view[0] ?? [0, 0]): Promise<boolean> {
    // ground drawn from this browser's copy is settled with the first view, wherever the person has moved meanwhile
    const asked = new Set(view.map(([cx, cz]) => chunkKey(cx, cz)));
    const keys = this.warmed.size ? [...view, ...[...this.warmed.keys()].filter((k) => !asked.has(k)).map((k) => k.split(":").map(Number) as [number, number])] : view;
    const call = ++this.ensures;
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
    const whole = keys.every(([cx, cz]) => this.isLoaded(cx, cz));
    if (call === this.ensures) this.trim(centre, keys);
    return whole;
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
   * up to its own. Chunks already known are left as they are. Returns the first failure (or null); a failed chunk waits for its pause.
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
      for (const t of part) {
        const key = keys.get(`${t.tx}:${t.tz}`);
        if (key) this.tileKeys.set(`${t.tx}:${t.tz}`, key);
        else this.tileKeys.delete(`${t.tx}:${t.tz}`);
        // drawn already from this browser's copy under the same key: it is current
        if (key) t.chunks = t.chunks.filter(([cx, cz]) => !this.settle(cx, cz, key, index.revision));
      }
      // sea: nothing there up to the index's revision
      for (const t of part) if (!keys.has(`${t.tx}:${t.tz}`)) for (const [cx, cz] of t.chunks) this.applySnapshot({ cx, cz, revision: index.revision, types: [], data: [] });
      const jobs = part
        .filter((t) => t.chunks.length && keys.has(`${t.tx}:${t.tz}`))
        .map((t) => async () => {
          const key = keys.get(`${t.tx}:${t.tz}`)!;
          try {
            this.requests++;
            const tile = await this.api.tile!(t.tx, t.tz, key);
            const revision = tile.key === key ? Math.max(index.revision, tile.revision) : tile.revision;
            const want = new Set(t.chunks.map(([cx, cz]) => chunkKey(cx, cz)));
            // the rest of the tile is here too: taken now, it is not fetched and read again a step later, and its buildings come whole
            for (const c of tile.chunks) if (want.has(chunkKey(c.cx, c.cz)) || !this.chunks.has(chunkKey(c.cx, c.cz))) this.applySnapshot({ ...c, revision });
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

  /** a chunk drawn by `warm` from a tile that turned out to be current: it counts as known from now on */
  private settle(cx: number, cz: number, key: string, revision: number): boolean {
    const k = chunkKey(cx, cz);
    if (this.warmed.get(k) !== key) return false;
    this.warmed.delete(k);
    this.chunks.set(k, revision);
    this.failedAt.delete(k);
    this.since = Math.min(this.since, revision);
    return true;
  }

  /** room for ground nobody looks at yet (what is read ahead must never push out what is on the screen) */
  get roomy(): boolean {
    return (this.sink.blockCount ?? 0) < this.maxBlocks / 2;
  }

  /** forgets the farthest known chunks beyond MAX_CHUNKS, then, beyond MAX_BLOCKS, the farthest ones outside the view */
  private trim([ox, oz]: readonly [number, number], view: ReadonlyArray<readonly [number, number]>): void {
    const heavy = () => (this.sink.blockCount ?? 0) > this.maxBlocks;
    if (this.chunks.size <= MAX_CHUNKS && !heavy()) return;
    const wanted = new Set(view.map(([cx, cz]) => chunkKey(cx, cz)));
    const far = [...this.chunks.keys()]
      .map((key) => {
        const [cx, cz] = key.split(":").map(Number) as [number, number];
        return { key, cx, cz, d: (cx - ox) ** 2 + (cz - oz) ** 2 };
      })
      .sort((a, b) => b.d - a.d);
    for (const { key, cx, cz } of far) {
      if (this.chunks.size <= MAX_CHUNKS) {
        if (!heavy()) break;
        if (wanted.has(key)) continue;
      }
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
      // nor does it take this answer: its actions would mark the chunk complete up to them, and those between would be skipped for good. The
      // next poll brings all of them (after a reload below every chunk is newer than they are)
      if (!lowered) for (const ch of res.changes) this.applyChange(ch);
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
