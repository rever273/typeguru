import { useEffect, useRef, useState, type RefObject } from 'react';
import { WORLD_LEAVE_MAX, type WorldChangeRequest } from '@typeguru/contracts';
import { worldLeave } from '../../api';
import type { SyncBlock, WorldSync } from '../sync';
import { buildsInPlaceOf, UndoSteps, type Step } from '../undoSteps';
import { SEND_GAP_MS, UNDO_SECONDS, UNDO_STEPS } from '../worldPageConfig';

/**
 * D243: the history of the last changes and the queue they leave by: what Undo takes back and for how long, the removals that wait for its end,
 * and what a hidden or closing page still sends
 */
export function useChangeHistory(syncRef: RefObject<WorldSync | null>) {
    // D243: the last own changes, builds and removals, are taken back one after another (count: how many are left; at: restarts the countdown)
    const [undo, setUndo] = useState<{ kind: 'build' | 'destroy'; left: number; count: number; at: number } | null>(null);
    const [steps] = useState(() => new UndoSteps(UNDO_STEPS));
    const queue = useRef<Promise<unknown>>(Promise.resolve());
    const lastSent = useRef(0);
    // the removals that wait leave when the countdown ends, or each at its own latest time while the person goes on
    const idleAt = useRef(0);
    const leave = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const arm = () => {
        clearTimeout(leave.current);
        const next = steps.nextSendBy();
        if (next === Infinity) return;
        leave.current = setTimeout(() => {
            steps.release(Date.now() >= idleAt.current ? Infinity : Date.now());
            leave.current = undefined;
            // (what was let go is sent in a moment and leaves the list; the rest is looked at again)
            if (Date.now() < idleAt.current) leave.current = setTimeout(arm, 250);
        }, Math.max(0, Math.min(next, idleAt.current) - Date.now()));
    };
    /** after a change or an undo: the button as the history is now, its countdown from the start */
    const showUndo = () => {
        const now = Date.now();
        const open = steps.open(now);
        const top = open[open.length - 1];
        idleAt.current = now + UNDO_SECONDS * 1000;
        setUndo(top ? { kind: top.kind, left: UNDO_SECONDS, count: open.length, at: now } : null);
        arm();
    };
    /** the history changed by itself (an answer came): a button on the screen follows, its countdown goes on */
    const refreshUndo = () => {
        const open = steps.open(Date.now());
        const top = open[open.length - 1];
        setUndo((u) => (u && top ? { ...u, kind: top.kind, count: open.length } : null));
    };
    /** the changes without an answer yet, in their order, as a closing page hands them over (an undo has its own key: its step is a build) */
    const unanswered = useRef(new Map<Step | string, WorldChangeRequest>());
    /** the server refused to take a block away: it comes back, and what was built in its place meanwhile goes (the server would refuse that too) */
    const bringBack = (block: SyncBlock) => {
        for (const step of buildsInPlaceOf([...unanswered.current.keys()].filter((key) => typeof key !== 'string'), block)) steps.drop(step);
        syncRef.current?.unhide(block);
        refreshUndo();
    };
    const releaseAll = useRef(() => {});
    releaseAll.current = () => {
        clearTimeout(leave.current);
        steps.release(Infinity);
    };
    const handOver = useRef(() => {});
    // a closing page has no time for one answer after another: the server gets all of it in one request and applies it in order, at the pace
    // it allows. If the page lives on, the queue sends it again under the same request ids, and the server answers with what it stored
    handOver.current = () => {
        releaseAll.current();
        const handed = [...unanswered.current].slice(0, WORLD_LEAVE_MAX);
        if (!handed.length) return;
        void worldLeave({ changes: handed.map(([, change]) => change) }).catch(() => {});
        // the page may come back (the browser's Back): the server has these now, so they cannot be dropped here as if they had never gone
        for (const [step] of handed) if (typeof step !== 'string' && step.state === 'waiting') steps.sent(step);
        refreshUndo();
    };
    // leaving or hiding the page sends a waiting removal at once
    useEffect(() => {
        const onHide = () => {
            if (document.visibilityState === 'hidden') releaseAll.current();
        };
        const onLeave = () => handOver.current();
        document.addEventListener('visibilitychange', onHide);
        window.addEventListener('pagehide', onLeave);
        return () => {
            document.removeEventListener('visibilitychange', onHide);
            releaseAll.current();
            // the queue goes on after the map is left for another page of the site: until it is empty a closing tab still hands it over
            void queue.current.finally(() => window.removeEventListener('pagehide', onLeave));
        };
    }, []);

    /** the server takes no more than 8 changes in 2 s from one person */
    const sendGap = async () => {
        const gap = lastSent.current + SEND_GAP_MS - Date.now();
        if (gap > 0) await new Promise((ok) => setTimeout(ok, gap));
        lastSent.current = Date.now();
    };
    /** D152: runs the server part of changes one after another, in the order they were made */
    const enqueue = <T,>(job: () => Promise<T>): Promise<T> => {
        const next = queue.current.then(job, job);
        queue.current = next.catch(() => {});
        return next;
    };
    // the undo button counts down and goes
    useEffect(() => {
        if (!undo) return;
        const timer = setTimeout(() => setUndo((u) => {
            const left = Math.ceil((idleAt.current - Date.now()) / 1000);
            return u && (left > 0 ? { ...u, left } : null);
        }), 1000);
        return () => clearTimeout(timer);
    }, [undo]);
    return { undo, setUndo, steps, unanswered, showUndo, refreshUndo, bringBack, sendGap, enqueue };
}
