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
