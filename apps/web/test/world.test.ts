import { describe, expect, it } from "vitest";
import { BLOCK_CATEGORIES, BLOCK_TYPES, packChunk, unpackChunk } from "@typeguru/core";
import type { WorldChangeTuple, WorldChanges } from "@typeguru/contracts";
import { LANGUAGES, resources } from "../src/i18n";
import { isPendingId, PENDING_BASE, WorldSync, type SyncBlock } from "../src/world/sync";

describe("TypeWorld texts", () => {
  it.each(LANGUAGES.map((l) => l.code))("%s names every block type and category, and nothing else", (code) => {
    const tr = resources[code].translation as unknown as { worldBlocks: Record<string, string>; world: { cat: Record<string, string> } };
    expect(Object.keys(tr.worldBlocks).sort()).toEqual(BLOCK_TYPES.map((b) => b.id).sort());
    for (const c of BLOCK_CATEGORIES) expect(tr.world.cat[c]).toBeTruthy();
  });
});

/** a map that records what is drawn */
const sinkOf = () => {
  const blocks = new Map<number, SyncBlock>();
  return {
    blocks,
    add: (b: SyncBlock) => void blocks.set(b.id, b),
    remove: (id: number) => void blocks.delete(id),
    blocksInChunk: (cx: number, cz: number) => [...blocks.values()].filter((b) => Math.floor(b.x / 16) === cx && Math.floor(b.z / 16) === cz),
  };
};
const empty = { land: 0, blocks: 0, typed: 0, builders: 0, builtTotal: 0, destroyedTotal: 0 };
const wallet = { balance: 0, earned: 0, buildSpent: 0, destroySpent: 0, built: 0, destroyed: 0 };
const build = (id: number, x: number, y: number, z: number): WorldChangeTuple => [id, "build", x, y, z, "grass", 0, id];
const destroy = (id: number, block: number, x: number, y: number, z: number): WorldChangeTuple => [id, "destroy", x, y, z, "grass", 0, block];

describe("TypeWorld chunk wire form", () => {
  it("packs and unpacks a chunk, negative cells included", () => {
    const blocks = [{ id: 40, x: -16, y: 3, z: -1, type: "red_brick", rot: 2 }, { id: 7, x: -1, y: 0, z: -16, type: "grass", rot: 0 }, { id: 9, x: -5, y: 1, z: -5, type: "red_brick", rot: 3 }];
    const packed = packChunk(-1, -1, blocks);
    expect(packed.types).toEqual(["grass", "red_brick"]);
    expect(unpackChunk(-1, -1, packed.types, packed.data)).toEqual([...blocks].sort((a, b) => a.id - b.id));
  });
});

describe("TypeWorld sync", () => {
  it("applies the actions after a snapshot once, in order; a late snapshot never brings back a removed block", async () => {
    const sink = sinkOf();
    const changes: WorldChanges = { revision: 12, changes: [build(10, 1, 0, 0), destroy(11, 3, 0, 0, 0), build(12, -1, 0, -1)], more: false, figures: empty, wallet };
    const sync = new WorldSync(sink, {
      chunks: async (keys) => ({ revision: 9, chunks: keys.map(([cx, cz]) => ({ cx, cz, revision: 9, ...packChunk(cx, cz, cx === 0 && cz === 0 ? [{ id: 3, x: 0, y: 0, z: 0, type: "grass", rot: 0 }] : []) })) }),
      changes: async () => changes,
    });
    sync.since = 9;
    await sync.ensure([[0, 0], [-1, -1]]);
    expect([...sink.blocks.keys()]).toEqual([3]);
    await sync.poll();
    expect([...sink.blocks.keys()].sort((a, b) => a - b)).toEqual([10, 12]);
    expect(sync.since).toBe(12);
    // the same answer again changes nothing
    await sync.poll();
    expect([...sink.blocks.keys()].sort((a, b) => a - b)).toEqual([10, 12]);
    // an old snapshot of chunk 0:0 (revision 9) is older than what the chunk has: ignored
    sync.applySnapshot({ cx: 0, cz: 0, revision: 9, ...packChunk(0, 0, [{ id: 3, x: 0, y: 0, z: 0, type: "grass", rot: 0 }]) });
    // a known chunk is not asked for again
    await sync.ensure([[0, 0], [-1, -1]]);
    expect(sync.requests).toBe(1);
    expect(sink.blocks.has(3)).toBe(false);
  });

  it("an own change shows at once and the chunk still takes the earlier actions of others", async () => {
    const sink = sinkOf();
    const sync = new WorldSync(sink, { chunks: async (keys) => ({ revision: 5, chunks: keys.map(([cx, cz]) => ({ cx, cz, revision: 5, types: [], data: [] })) }), changes: async () => ({ revision: 7, changes: [build(6, 2, 0, 2), build(7, 3, 0, 3)], more: false, figures: empty, wallet }) });
    sync.since = 5;
    await sync.ensure([[0, 0]]);
    sync.applyOwn(build(7, 3, 0, 3));
    expect(sink.blocks.has(7)).toBe(true);
    await sync.poll();
    expect([...sink.blocks.keys()].sort()).toEqual([6, 7]);
    // a chunk out of view stays known (no request when the view comes back)
    await sync.ensure([[5, 5]]);
    expect(sink.blocks.size).toBe(2);
    expect(sync.loadedChunks).toBe(2);
  });
  it("loads chunk requests a few at a time, nearest part first, and keeps the rest when one fails", async () => {
    const sink = sinkOf();
    let inFlight = 0;
    let most = 0;
    const asked: string[] = [];
    let fail = false;
    const sync = new WorldSync(sink, {
      chunks: async (keys) => {
        asked.push(`${keys[0]![0]}:${keys[0]![1]}`);
        inFlight++;
        most = Math.max(most, inFlight);
        await new Promise((ok) => setTimeout(ok, 5));
        inFlight--;
        if (fail) throw new Error("limit");
        return { revision: 1, chunks: keys.map(([cx, cz]) => ({ cx, cz, revision: 1, types: [], data: [] })) };
      },
      changes: async () => ({ revision: 1, changes: [], more: false, figures: empty, wallet }),
    });
    const keys: Array<[number, number]> = [];
    for (let cx = 0; cx < 20; cx++) for (let cz = 0; cz < 20; cz++) keys.push([cx, cz]);
    await sync.ensure(keys);
    expect(sync.loadedChunks).toBe(400);
    expect(sync.requests).toBe(7);
    expect(most).toBe(3);
    expect(asked[0]).toBe("0:0");
    // a failure is reported once; the chunks of the failed part wait for their pause, nothing stays "loading"
    fail = true;
    const more: Array<[number, number]> = [];
    for (let cx = 30; cx < 50; cx++) for (let cz = 0; cz < 10; cz++) more.push([cx, cz]);
    await expect(sync.ensure(more)).rejects.toThrow("limit");
    fail = false;
    await sync.ensure(more);
    expect(sync.loadedChunks).toBeLessThan(600);
    expect(sync.isLoaded(30, 0)).toBe(false);
  });

  it("reads new ground by tiles: one key request, sea tiles need nothing more, a tile under the read key is current up to the key request", async () => {
    const sink = sinkOf();
    const asked: string[] = [];
    const tile = (tx: number, tz: number, key: string, revision: number, blocks: SyncBlock[]) => ({
      tx,
      tz,
      key,
      revision,
      chunks: Array.from({ length: 16 }, (_, i) => {
        const cx = tx * 4 + Math.floor(i / 4);
        const cz = tz * 4 + (i % 4);
        return { cx, cz, revision, ...packChunk(cx, cz, blocks.filter((b) => Math.floor(b.x / 16) === cx && Math.floor(b.z / 16) === cz)) };
      }),
    });
    const sync = new WorldSync(sink, {
      chunks: async () => {
        throw new Error("not used");
      },
      changes: async () => ({ revision: 50, changes: [], more: false, figures: empty, wallet }),
      tileIndex: async (tiles) => {
        asked.push(`index ${tiles.map((t) => t.join(":")).join(",")}`);
        return { revision: 50, tiles: [[0, 0, "1.10.1"], [1, 0, "1.12.1"]] };
      },
      tile: async (tx, tz, key) => {
        asked.push(`tile ${tx}:${tz}`);
        // tile 0:0 is served under the key read (an old cached answer made at revision 20); tile 1:0 changed since (sent on to a newer key)
        return tx === 0 ? tile(0, 0, key, 20, [{ id: 10, x: 1, y: 0, z: 1, type: "grass", rot: 0 }]) : tile(1, 0, "1.60.2", 60, [{ id: 12, x: 70, y: 0, z: 1, type: "grass", rot: 0 }, { id: 60, x: 71, y: 0, z: 1, type: "grass", rot: 0 }]);
      },
    });
    sync.since = 50;
    await sync.ensure([[0, 0], [4, 0], [8, 0], [1, 0]]);
    expect(asked[0]).toBe("index 0:0,1:0,2:0");
    expect(asked.filter((a) => a.startsWith("tile")).sort()).toEqual(["tile 0:0", "tile 1:0"]);
    expect([...sink.blocks.keys()].sort((a, b) => a - b)).toEqual([10, 12, 60]);
    // only the asked chunks are known; the sea tile's chunk is known and empty
    expect(sync.isLoaded(8, 0) && sync.isLoaded(1, 0) && !sync.isLoaded(2, 0)).toBe(true);
    // labels: the old cached tile counts up to the key request (50), the newer one up to its own revision: the poll cursor never goes back
    expect(sync.since).toBe(50);
  });

  it("a snapshot landing while a poll is in flight keeps the cursor down, so the next poll brings the actions it missed", async () => {
    const sink = sinkOf();
    let release: () => void = () => {};
    const asked: number[] = [];
    const sync = new WorldSync(sink, {
      chunks: async () => ({ revision: 0, chunks: [] }),
      changes: async (since) => {
        asked.push(since);
        if (asked.length === 1) await new Promise<void>((ok) => (release = ok));
        return since < 101 ? { revision: 102, changes: [build(101, 1, 0, 1), build(102, 40, 0, 40)], more: false, figures: empty, wallet } : { revision: 102, changes: [build(102, 40, 0, 40)], more: false, figures: empty, wallet };
      },
    });
    sync.since = 101;
    sync.applySnapshot({ cx: 2, cz: 2, revision: 101, types: [], data: [] });
    const first = sync.poll();
    await Promise.resolve();
    // a slow tile: chunk 0:0 complete up to 100 only
    sync.applySnapshot({ cx: 0, cz: 0, revision: 100, types: [], data: [] });
    release();
    await first;
    expect(sync.since).toBe(100);
    await sync.poll();
    expect(asked).toEqual([101, 100]);
    expect(sink.blocks.has(101)).toBe(true);
  });

  it("a confirmed own build takes its real id in place; a build stored differently is replaced as before", async () => {
    const blocks = new Map<number, SyncBlock>();
    let adds = 0;
    let removes = 0;
    const sink = {
      add: (b: SyncBlock) => {
        if (blocks.has(b.id)) return;
        adds++;
        blocks.set(b.id, b);
      },
      remove: (id: number) => void (blocks.delete(id) && removes++),
      blocksInChunk: (cx: number, cz: number) => [...blocks.values()].filter((b) => Math.floor(b.x / 16) === cx && Math.floor(b.z / 16) === cz),
      rekey: (from: number, to: number) => {
        const b = blocks.get(from);
        if (!b || blocks.has(to)) return false;
        blocks.delete(from);
        b.id = to;
        blocks.set(to, b);
        return true;
      },
    };
    const sync = new WorldSync(sink, { chunks: async (keys) => ({ revision: 4, chunks: keys.map(([cx, cz]) => ({ cx, cz, revision: 4, types: [], data: [] })) }), changes: async () => ({ revision: 6, changes: [], more: false, figures: empty, wallet }) });
    sync.since = 4;
    await sync.ensure([[0, 0]]);
    const a = { id: PENDING_BASE + 1, x: 1, y: 0, z: 1, type: "grass", rot: 0 };
    sync.addPending(a);
    adds = 0;
    sync.confirmPending(PENDING_BASE + 1, build(7, 1, 0, 1));
    sync.dropPending(PENDING_BASE + 1);
    sync.applyOwn(build(7, 1, 0, 1));
    expect([...blocks.keys()]).toEqual([7]);
    expect(adds + removes).toBe(0);
    // stored with another turn: the shown block goes and the stored one comes
    const b = { id: PENDING_BASE + 2, x: 2, y: 0, z: 2, type: "grass", rot: 1 };
    sync.addPending(b);
    sync.confirmPending(PENDING_BASE + 2, build(8, 2, 0, 2));
    sync.dropPending(PENDING_BASE + 2);
    sync.applyOwn(build(8, 2, 0, 2));
    expect([...blocks.keys()].sort()).toEqual([7, 8]);
    expect(blocks.get(8)!.rot).toBe(0);
  });

  it("D152: a build shown before the answer survives a snapshot, gives way to a real block in its cell and goes when dropped", async () => {
    const sink = sinkOf();
    const sync = new WorldSync(sink, { chunks: async (keys) => ({ revision: 4, chunks: keys.map(([cx, cz]) => ({ cx, cz, revision: 4, types: [], data: [] })) }), changes: async () => ({ revision: 6, changes: [build(6, 2, 0, 2)], more: false, figures: empty, wallet }) });
    sync.since = 4;
    await sync.ensure([[0, 0]]);
    const a = { id: PENDING_BASE + 1, x: 1, y: 0, z: 1, type: "grass", rot: 0 };
    const b = { id: PENDING_BASE + 2, x: 2, y: 0, z: 2, type: "grass", rot: 0 };
    sync.addPending(a);
    sync.addPending(b);
    expect(isPendingId(a.id) && !isPendingId(6)).toBe(true);
    // a newer snapshot redraws the chunk: both stay
    sync.applySnapshot({ cx: 0, cz: 0, revision: 5, types: [], data: [] });
    expect(sink.blocks.has(a.id) && sink.blocks.has(b.id)).toBe(true);
    // a real block in b's cell takes its place (b is confirmed, or refused); a stays until its answer
    await sync.poll();
    expect(sink.blocks.has(b.id)).toBe(false);
    expect(sink.blocks.has(6)).toBe(true);
    sync.dropPending(a.id);
    expect(sink.blocks.has(a.id)).toBe(false);
    // dropping again, or dropping one already replaced, changes nothing
    sync.dropPending(b.id);
    expect(sink.blocks.has(6)).toBe(true);
  });
  it("D154: a real piece of decor on another wall of the cell leaves a pending piece in place", async () => {
    const sink = sinkOf();
    const decor = (id: number, rot: number): WorldChangeTuple => [id, "build", 1, 1, 1, "ivy", rot, id];
    const sync = new WorldSync(sink, { chunks: async (keys) => ({ revision: 4, chunks: keys.map(([cx, cz]) => ({ cx, cz, revision: 4, types: [], data: [] })) }), changes: async () => ({ revision: 6, changes: [decor(5, 0), decor(6, 1)], more: false, figures: empty, wallet }) });
    sync.since = 4;
    await sync.ensure([[0, 0]]);
    const a = { id: PENDING_BASE + 1, x: 1, y: 1, z: 1, type: "painting_landscape", rot: 2 };
    const b = { id: PENDING_BASE + 2, x: 1, y: 1, z: 1, type: "painting_landscape", rot: 1 };
    sync.addPending(a);
    sync.addPending(b);
    await sync.poll();
    expect(sink.blocks.has(a.id)).toBe(true);
    expect(sink.blocks.has(b.id)).toBe(false);
  });
  it("D144: a removal waiting for its undo hides the block from snapshots and polls; undo brings it back", async () => {
    const sink = sinkOf();
    const block = { id: 3, x: 0, y: 0, z: 0, type: "grass", rot: 0 };
    const sync = new WorldSync(sink, {
      chunks: async (keys) => ({ revision: 9, chunks: keys.map(([cx, cz]) => ({ cx, cz, revision: 9, ...packChunk(cx, cz, [block]) })) }),
      changes: async () => ({ revision: 9, changes: [], more: false, figures: empty, wallet }),
    });
    sync.since = 9;
    await sync.ensure([[0, 0]]);
    sync.hide(3);
    expect(sink.blocks.has(3)).toBe(false);
    await sync.reloadAll();
    expect(sink.blocks.has(3)).toBe(false);
    sync.unhide(block);
    expect(sink.blocks.has(3)).toBe(true);
    // sent and confirmed: gone for good
    sync.hide(3);
    sync.applyOwn(destroy(10, 3, 0, 0, 0));
    sync.forget(3);
    sync.unhide(block);
    expect(sink.blocks.has(3)).toBe(false);
  });
});
