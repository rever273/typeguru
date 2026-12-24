import { describe, expect, it } from "vitest";
import { WorldSync, PENDING_BASE, type SyncBlock } from "../src/world/sync";
import { buildsInPlaceOf, undoInTurn, UndoSteps, type Step } from "../src/world/undoSteps";

const block = (id: number) => ({ id, x: id, y: 0, z: 0, type: "grass", rot: 0 });
const ids = (s: UndoSteps, now = 0) => s.open(now).map((x) => `${x.kind[0]}${x.block.id}`);
const gone = async (step: Step) => Promise.race([step.go.then(() => true), new Promise<boolean>((ok) => setTimeout(() => ok(false), 0))]);

describe("the history of Undo (D243)", () => {
  it("the owner's case: two builds and three removals come back strictly in the reverse order", () => {
    const s = new UndoSteps(10);
    for (const id of [1, 2]) {
      const b = s.add("build", block(id));
      s.sent(b);
      s.stored(b, block(id), 0);
    }
    const back: string[] = [];
    for (const id of [3, 4, 5]) s.add("destroy", block(id), 20_000).onDrop = () => back.push(`shown ${id}`);
    while (s.open(0).length) {
      const top = s.open(0)[s.open(0).length - 1]!;
      if (!s.drop(top)) {
        back.push(`undo ${top.block.id}`);
        s.forget(top);
      }
    }
    expect(back).toEqual(["shown 5", "shown 4", "shown 3", "undo 2", "undo 1"]);
  });

  it("a removal waits until it is let go; a build after it is dropped without a request while it waits behind", async () => {
    const s = new UndoSteps(10);
    const d = s.add("destroy", block(1), 20_000);
    const b = s.add("build", block(100));
    expect([await gone(d), await gone(b)]).toEqual([false, true]);
    expect(s.waitingBuild(100)).toBe(b);
    expect(s.drop(b)).toBe(true);
    expect(s.drop(b)).toBe(false);
    s.release(Infinity);
    expect(await gone(d)).toBe(true);
  });

  it("a removal that has gone ends the history before it, so nothing is skipped over", () => {
    const s = new UndoSteps(10);
    const b = s.add("build", block(1));
    s.sent(b);
    s.stored(b, block(1), 0);
    const d = s.add("destroy", block(2), 20_000);
    const after = s.add("destroy", block(3), 20_000);
    s.sent(d);
    expect(ids(s)).toEqual(["d3"]);
    expect(s.drop(d)).toBe(false);
    expect(s.drop(after)).toBe(true);
  });

  it("keeps the last ten; the removal that falls out is sent, one whose time is over takes those before it along", async () => {
    const s = new UndoSteps(10);
    const all = Array.from({ length: 12 }, (_, i) => s.add("destroy", block(i), 1000 + i));
    expect(ids(s)).toHaveLength(10);
    expect([await gone(all[0]!), await gone(all[1]!), await gone(all[2]!)]).toEqual([true, true, false]);
    expect(s.nextSendBy()).toBe(1002);
    s.release(1003);
    expect([await gone(all[2]!), await gone(all[3]!), await gone(all[4]!)]).toEqual([true, true, false]);
  });

  it("a build leaves the history a minute after it was stored; an undo the server did not get comes back as the newest stored one", () => {
    const s = new UndoSteps(10);
    const [a, b] = [1, 2].map((id) => {
      const step = s.add("build", block(id));
      s.sent(step);
      s.stored(step, block(id), id * 1000);
      return step;
    });
    s.forget(b!);
    s.add("destroy", block(9), 20_000);
    s.restore(b!);
    expect(ids(s)).toEqual(["b1", "b2", "d9"]);
    expect(ids(s, 61_500)).toEqual(["b2", "d9"]);
    expect(a!.state).toBe("stored");
  });
});

describe("Undo and the queue of changes", () => {
  /** the queue of the page: one change after another */
  const line = () => {
    let last: Promise<unknown> = Promise.resolve();
    return <T,>(job: () => Promise<T>): Promise<T> => {
      const next = last.then(job, job);
      last = next.catch(() => {});
      return next;
    };
  };

  it("two quick undos go in the reverse order, also while the upper build is still on its way", async () => {
    const s = new UndoSteps(10);
    const enqueue = line();
    const log: string[] = [];
    let answer = () => {};
    const build = (id: number, wait: Promise<void>) => {
      const step = s.add("build", block(id));
      step.done = enqueue(async () => {
        s.sent(step);
        await wait;
        s.stored(step, block(id), 0);
        log.push(`build ${id}`);
        return true;
      });
      return step;
    };
    const lower = build(1, Promise.resolve());
    await lower.done;
    const upper = build(2, new Promise<void>((ok) => (answer = ok)));
    await new Promise((ok) => setTimeout(ok, 0));
    expect([lower.state, upper.state]).toEqual(["stored", "sent"]);
    const undone = [upper, lower].map((step) => undoInTurn(enqueue, step, async () => void log.push(`undo ${step.block.id}`)));
    answer();
    await Promise.all(undone);
    expect(log).toEqual(["build 1", "build 2", "undo 2", "undo 1"]);
  });

  it("nothing is undone when the build was refused", async () => {
    const step = new UndoSteps(10).add("build", block(1));
    step.done = Promise.resolve(false);
    let undone = false;
    await undoInTurn(line(), step, async () => void (undone = true));
    expect(undone).toBe(false);
  });

  it("a block that could not be removed is shown again although something was built in its place", () => {
    // as the engine puts blocks in: a newer one (higher id) keeps its place
    const shown = new Map<number, SyncBlock>();
    const same = (a: SyncBlock, b: SyncBlock) => a.x === b.x && a.y === b.y && a.z === b.z;
    const sink = {
      add: (b: SyncBlock) => { if (![...shown.values()].some((o) => same(o, b) && o.id > b.id)) shown.set(b.id, b); },
      remove: (id: number) => void shown.delete(id),
      blocksInChunk: () => [...shown.values()],
    };
    const sync = new WorldSync(sink as never, {} as never);
    sync.isLoaded = () => true;
    const theirs = block(7);
    sink.add(theirs);
    const s = new UndoSteps(10);
    const removal = s.add("destroy", theirs, 20_000);
    sync.hide(theirs.id);
    const mine = { ...block(PENDING_BASE + 1), x: 7 };
    const build = s.add("build", mine);
    build.onDrop = () => sync.dropPending(mine.id);
    sync.addPending(mine);
    const elsewhere = s.add("build", block(PENDING_BASE + 2));
    expect([...shown.keys()]).toEqual([mine.id]);
    // the server refuses the removal
    s.sent(removal);
    for (const step of buildsInPlaceOf([removal, build, elsewhere], theirs)) s.drop(step);
    sync.unhide(theirs);
    expect([...shown.keys()]).toEqual([theirs.id]);
    expect([build.state, elsewhere.state]).toEqual(["dropped", "waiting"]);
    // the build had already gone to the server: the block waits under it, and is shown when that build is refused too
    sync.hide(theirs.id);
    sync.addPending(mine);
    sync.unhide(theirs);
    expect([...shown.keys()]).toEqual([mine.id]);
    sync.dropPending(mine.id);
    expect([...shown.keys()]).toEqual([theirs.id]);
  });
});
