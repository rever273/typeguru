import { slotsClash, WORLD } from '@typeguru/core';
import type { SyncBlock } from './sync';

/**
 * D243: the last own changes, taken back strictly in the reverse order, builds and removals alike. A removal cannot be undone on the server, so it
 * waits on this page (its block is only hidden) until its time is over; the queue that sends changes is one, so whatever is done after it waits
 * behind it. A step that has not been sent yet is simply dropped; a stored build is undone by the server. A removal that has gone cannot come
 * back: the history starts again after it, so Undo never skips over a change.
 */
export interface Step {
    kind: 'build' | 'destroy';
    /** the block as shown; a stored build has its real id */
    block: SyncBlock;
    state: 'waiting' | 'sent' | 'stored' | 'dropped';
    storedAt: number;
    /** a removal leaves at this time at the latest */
    sendBy: number;
    /** the queue waits for it: at once for a build, for a removal when it is let go or dropped */
    go: Promise<void>;
    letGo: () => void;
    /** takes back what the page showed for a step that never went */
    onDrop: () => void;
    /** the answer: true when the change went through */
    done: Promise<boolean>;
    /** the request of the build or removal itself, and of its undo */
    requestId?: string;
    undoRequestId?: string;
}

export class UndoSteps {
    private list: Step[] = [];
    constructor(private readonly most: number) {}

    add(kind: Step['kind'], block: SyncBlock, sendBy = Infinity): Step {
        let letGo = () => {};
        const go = kind === 'build' ? Promise.resolve() : new Promise<void>((ok) => { letGo = ok; });
        const step: Step = { kind, block, state: 'waiting', storedAt: 0, sendBy, go, letGo, onDrop: () => {}, done: Promise.resolve(false) };
        this.list.push(step);
        while (this.list.length > this.most) this.list.shift()!.letGo();
        return step;
    }

    /** the step is being sent; a removal ends the history before it */
    sent(step: Step): void {
        step.state = 'sent';
        if (step.kind === 'destroy') this.list = this.list.slice(this.list.indexOf(step) + 1);
    }
    stored(step: Step, block: SyncBlock, now: number): void {
        step.state = 'stored';
        step.block = block;
        step.storedAt = now;
    }
    forget(step: Step): void {
        this.list = this.list.filter((s) => s !== step);
    }
    forgetBlock(id: number): void {
        this.list = this.list.filter((s) => s.block.id !== id);
    }
    /** an undo that did not reach the server: its step comes back to its place, the newest */
    restore(step: Step): void {
        const at = this.list.findIndex((s) => s.state !== 'stored');
        this.list.splice(at < 0 ? this.list.length : at, 0, step);
    }
    /** a step the server has not been told about goes without a trace; false: it is already on its way */
    drop(step: Step): boolean {
        if (step.state !== 'waiting') return false;
        step.state = 'dropped';
        this.forget(step);
        step.onDrop();
        step.letGo();
        return true;
    }

    /** the steps that can still be taken back, oldest first (a build for a minute after it was stored: the server's limit) */
    open(now: number): readonly Step[] {
        this.list = this.list.filter((s) => s.state !== 'stored' || now - s.storedAt < WORLD.freeRemovalMs);
        return this.list;
    }
    /** the build shown under this id that has not been sent */
    waitingBuild(id: number): Step | undefined {
        return this.list.find((s) => s.kind === 'build' && s.state === 'waiting' && s.block.id === id);
    }
    /** lets go the removals whose time is over, with those before them; `now` = Infinity: all */
    release(now: number): void {
        const last = this.list.findLastIndex((s) => s.kind === 'destroy' && s.sendBy <= now);
        for (const s of this.list.slice(0, last + 1)) s.letGo();
        if (now === Infinity) for (const s of this.list) s.letGo();
    }
    /** when the next removal has to leave (Infinity: none waits) */
    nextSendBy(): number {
        return Math.min(Infinity, ...this.list.filter((s) => s.kind === 'destroy' && s.state === 'waiting').map((s) => s.sendBy));
    }
}

/**
 * The server's part of taking back a build that has gone takes its place in the queue at once, also while the answer of that build is awaited: of two
 * quick undos the block on top goes before the one under it. Nothing is undone when the build was refused.
 */
export const undoInTurn = (enqueue: (job: () => Promise<void>) => Promise<void>, step: Step, undo: () => Promise<void>): Promise<void> =>
    enqueue(async () => {
        if (await step.done) await undo();
    });

/** the builds not sent yet that stand in the place of a block: when that block has to come back they cannot stay */
export const buildsInPlaceOf = (steps: Iterable<Step>, block: SyncBlock): Step[] =>
    [...steps].filter((s) => s.kind === 'build' && s.state === 'waiting' && s.block.x === block.x && s.block.y === block.y && s.block.z === block.z && slotsClash(s.block, block));
