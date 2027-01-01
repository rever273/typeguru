import { useRef, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { useTranslation } from 'react-i18next';
import type { WorldActionResult, WorldBlockInfo, WorldHomeState, WorldState } from '@typeguru/contracts';
import { WORLD_GUEST_BUILD_LIMIT, blockType, chunkOf, letterPayment, WORLD, type LetterPrice, type UnlockProgress } from '@typeguru/core';
import { ApiRequestError, fetchWorldHome, fetchWorldState, worldBuild, worldDestroy, worldUndo } from '../api';
import { useDailyTask, previewDaily } from './goals/useDailyTask';
import { placementSound, playBlockSound } from './blockSounds';
import { WorldEngine, type Block, type Hover } from './engine';
import { communityHint } from './communityView';
import { isPendingId, PENDING_BASE, WorldSync, type SyncBlock } from './sync';
import { centreOf, liftOf, type TryPlan } from './homeFit';
import type { GuideProject } from './guide';
import { changeRequest, flashBlockers, refusedNotice, withRetry } from './page/changeAnswers';
import { useChangeHistory } from './page/useChangeHistory';
import { useChangePreview } from './page/useChangePreview';
import { useChangeQuotes } from './page/useChangeQuotes';
import type { WorldPlots } from './page/useWorldPlots';
import type { WorldWallets } from './page/useWorldWallet';
import { undoInTurn, type Step } from './undoSteps';
import { PreviewHome, type HoverLine, type LiveView, type Target, type Notice, RECENT_BLOCKS, RECENT_KEY, DESTROY_KEY, FIRST_KEY, type TryTarget, REMOVAL_WAIT_MS, store, requestId, NO_PROGRESS } from './worldPageConfig';

type Setter<T> = Dispatch<SetStateAction<T>>;

/** what the change logic reads from and writes to the page (refs are read when a change runs, never captured) */
export interface WorldChangesDeps {
    engineRef: RefObject<WorldEngine | null>;
    syncRef: RefObject<WorldSync | null>;
    live: RefObject<LiveView>;
    setState: Setter<WorldState | null>;
    // the pointer and the hover line
    cursor: RefObject<{ x: number; y: number } | null>;
    lastHover: RefObject<Hover>;
    shiftRef: RefObject<boolean>;
    onHover: RefObject<(h: Hover, at?: { x: number; y: number }, tree?: { x: number; z: number }) => void>;
    setHoverLine: (v: HoverLine | null) => void;
    setPriceTag: (v: { text: string; bad: boolean } | null) => void;
    infosRef: RefObject<Record<number, WorldBlockInfo | 'gone'>>;
    // the wallet and the order of answers
    wallets: WorldWallets;
    mine: RefObject<Set<number>>;
    inFlight: RefObject<Set<string>>;
    // notices
    show: (n: Notice | null) => void;
    fmt: (n: number) => string;
    lockOf: (id: string | null | undefined, s?: { progress?: UnlockProgress } | null) => Notice | null;
    rareShort: (p: LetterPrice) => Notice;
    soundRef: RefObject<boolean>;
    setWarnDestroy: Setter<boolean>;
    setFirstBlock: Setter<boolean>;
    setEditedWorld: Setter<boolean>;
    setRecent: Setter<string[]>;
    inviteDismissed: boolean;
    dismissInvite: () => void;
    // homes, letters, goals and guides
    home: WorldHomeState | null;
    setHome: Setter<WorldHomeState | null>;
    plotTrees: WorldPlots['plotTrees'];
    refreshPlots: RefObject<(force?: boolean) => void>;
    albumHaveRef: RefObject<Record<string, number>>;
    setAlbumHave: Setter<Record<string, number>>;
    refreshOwnLetters: RefObject<() => void>;
    daily: ReturnType<typeof useDailyTask>;
    tryTarget: TryTarget | null;
    guidePlan: TryPlan | null;
    ordinaryGuide: GuideProject | null;
    projectBuild: RefObject<{ project: GuideProject; id: number } | null>;
    restoreProject: RefObject<(id: number) => void>;
}

/**
 * TypeWorld's paid changes (D127, D144, D148, D151, D152): the click that makes one, its request and the server's answer, and
 * Undo (also Ctrl+Z). What a change would be and cost is in useChangeQuotes.ts, how it is shown before the click in useChangePreview.ts, the
 * queue, the delayed removal and the history in useChangeHistory.ts.
 */
export function useWorldChanges(deps: WorldChangesDeps) {
    const { t } = useTranslation();
    const { albumHaveRef, cursor, daily, dismissInvite, engineRef, fmt, guidePlan, home, inFlight, infosRef, inviteDismissed, lastHover, live, lockOf, mine, onHover, ordinaryGuide, plotTrees, projectBuild, rareShort, refreshOwnLetters, refreshPlots, restoreProject, setAlbumHave, setEditedWorld, setFirstBlock, setHome, setHoverLine, setPriceTag, setRecent, setState, setWarnDestroy, shiftRef, show, soundRef, syncRef, tryTarget, wallets } = deps;
    const { applyServer, owed, seq, serverWallet, showBalance } = wallets;
    const quotes = useChangeQuotes({ engineRef, live, shiftRef, infosRef, mine, home, plotTrees });
    const { targetOf, refusal, isMine, supportOf, quoteOf, ownBuilt, revisedRemovalPrices, takenUp } = quotes;
    const { placeTag, preview } = useChangePreview({ engineRef, live, cursor, albumHaveRef, quotes, setHoverLine, setPriceTag, fmt });
    const { undo, setUndo, steps, unanswered, showUndo, refreshUndo, bringBack, sendGap, enqueue } = useChangeHistory(syncRef);
    const pendingSeq = useRef(0);
    /** the preview after the map changed: what is under the pointer now, though it did not move (a finger leaves no pointer; nothing while the view is dragged) */
    const lookAgain = () => onHover.current(lastHover.current && (engineRef.current?.pointed() ?? lastHover.current));

    const act = async (target: Target) => {
        if (previewDaily || PreviewHome) return;
        const engine = engineRef.current;
        const sync = syncRef.current;
        const s = live.current.state;
        if (!engine || !sync || !s) return;
        if (target.kind === 'destroy' && !engine.blockById(target.block.id)) return;
        // a block shown before the server answered: dropped while it waits its turn here, let be while it is on its way
        const unsent = target.kind === 'destroy' && isPendingId(target.block.id) ? steps.waitingBuild(target.block.id) : undefined;
        if (target.kind === 'destroy' && isPendingId(target.block.id) && !unsent) return;
        if (!s.signedIn && target.kind === 'destroy' && !unsent && !isMine(target.block.id))
            return show({ key: 'world.guestOwnOnly', tone: 'info' });
        if (!s.signedIn && target.kind === 'build' && s.wallet.built >= WORLD_GUEST_BUILD_LIMIT)
            return show({ key: 'world.guestLimit', tone: 'info', login: true });
        if (!s.canEdit) return show({ key: s.mode === 'read_only' ? 'world.errors.WORLD_READ_ONLY' : 'world.errors.WORLD_BLOCKED', tone: 'bad' });
        if (target.kind === 'destroy' && s.mode === 'no_destroy') return show({ key: 'world.errors.WORLD_DESTROY_OFF', tone: 'bad' });
        if (target.kind === 'destroy' && !store.get<boolean>(DESTROY_KEY, false)) {
            setWarnDestroy(true);
            return;
        }
        const why = refusal(target);
        if (why) {
            if (target.kind === 'destroy') flashBlockers(engine, sync, target.block, why);
            if (why === 'COMMUNITY_BLUEPRINT' && target.kind === 'build') {
                const hint = communityHint(target.x, target.y, target.z, t);
                return show({ key: hint.key, values: hint.values, tone: 'bad' });
            }
            return show({ key: `world.errors.${why}`, tone: 'bad' });
        }
        if (unsent) {
            if (steps.drop(unsent) && soundRef.current) playBlockSound('remove');
            refreshUndo();
            return;
        }
        // D167: a special piece needs its letters first (the server checks again).
        const lock = target.kind === 'build' ? lockOf(live.current.typeId) : null;
        if (lock) return show(lock);
        // Tile snapshots already supply owned IDs. The ordered server request validates the
        // quoted price and can recognise a free removal even if the block details were never opened.
        const price = quoteOf(target).price;
        if (!live.current.adminOn && s.wallet.balance < price)
            return show({
                key: 'world.notEnough',
                values: { price: fmt(price), balance: fmt(s.wallet.balance), missing: fmt(price - s.wallet.balance) },
                tone: 'bad',
                practice: true,
            });
        // D191: a rare piece also takes letters from the album; they are taken off here at once (a quick second click sees the rest), and
        // the album is read again after the server's answer
        const rare = target.kind === 'build' && !live.current.adminOn ? blockType(live.current.typeId ?? '')?.letters : undefined;
        if (rare) {
            const pay = letterPayment(albumHaveRef.current, rare);
            if (!pay) return show(rareShort(rare));
            const left = { ...albumHaveRef.current };
            for (const [key, n] of Object.entries(pay)) left[key] = (left[key] ?? 0) - n;
            albumHaveRef.current = left;
            setAlbumHave(left);
        }
        await commit(target, price, target.kind === 'build' ? live.current.typeId : null);
        if (rare) refreshOwnLetters.current();
    };

    /** a build the server has stored: whose it is, what it finishes and what is said about it */
    const placed = ({ target, tid, res, sync, step, startedTask, admin }: {
        target: Extract<Target, { kind: 'build' }>;
        tid: string;
        res: WorldActionResult;
        sync: WorldSync;
        step: Step;
        startedTask: ReturnType<typeof daily.capture>;
        admin: boolean;
    }) => {
        const blockId = res.change[7];
        ownBuilt.current.set(blockId, Date.now());
        mine.current.add(blockId);
        refreshUndo();
        if (!res.replayed) {
            if (!inviteDismissed) dismissInvite();
            if (ordinaryGuide && guidePlan && !tryTarget) {
                const [cx, cz] = centreOf(guidePlan);
                if (guidePlan.elements.some(e => e.required && e.y + liftOf(guidePlan, ordinaryGuide.anchor) === target.y
                    && e.x === target.x - ordinaryGuide.anchor.x + cx && e.z === target.z - ordinaryGuide.anchor.z + cz)) {
                    projectBuild.current = { project: ordinaryGuide, id: blockId };
                }
            }
            if (!admin) daily.placed(step.block, startedTask, p =>
                sync.isLoaded(chunkOf(p.x), chunkOf(p.z)) && engineRef.current?.blockById(p.id) == null);
        }
        // D151: after a person's very first block, a word about points and about other people's buildings (once)
        if (!res.replayed && !admin && res.wallet.built === 1 && !store.get<boolean>(FIRST_KEY, false)) {
            store.set(FIRST_KEY, true);
            setFirstBlock(true);
        }
        const core = home?.core;
        if (!admin && home?.status === 'pending' && core && target.x >= core[0] && target.x <= core[2] && target.z >= core[1] && target.z <= core[3]) {
            void fetchWorldHome().then(updated => {
                setHome(current => current?.status === 'pending' && current.key === home.key ? updated : current);
                refreshPlots.current();
            }).catch(() => {});
        }
        setRecent((list) => {
            const next = [tid, ...list.filter((x) => x !== tid)].slice(0, RECENT_BLOCKS);
            store.set(RECENT_KEY, next);
            return next;
        });
    };
    /** a removal the server has made */
    const removed = (block: Block, res: WorldActionResult, balanceBefore: number | undefined, sync: WorldSync) => {
        // D191: a rare piece taken back within its minute gives its letters back
        if (blockType(block.type)?.letters) refreshOwnLetters.current();
        sync.forget(block.id);
        daily.removed(block.id);
        restoreProject.current(block.id);
        ownBuilt.current.delete(block.id);
        revisedRemovalPrices.current.delete(block.id);
        steps.forgetBlock(block.id);
        refreshUndo();
        // the refund as the server made it (the price once paid), not as this page guessed it (builds still unanswered left aside)
        const refund = res.wallet.balance - (balanceBefore ?? res.wallet.balance);
        if (!res.replayed && refund > 0) show({ key: 'world.freeRemoved', values: { points: fmt(refund) }, tone: 'info' });
    };
    /**
     * sends one change and applies the answer. D152: a build is shown at once (a block with a temporary id, its price taken off the balance)
     * and goes only if the server refuses it; a refused removal brings its block back
     */
    const commit = async (target: Target, price: number, tid: string | null, admin = live.current.adminOn): Promise<boolean> => {
        // read after the answer: a removal sent while the page closes still goes through when the map is already gone
        const syncNow = () => syncRef.current;
        if (target.kind === 'build' && !tid) return false;
        // Distinct wall decorations can share a cell. Each removal still has its own block ID.
        const actionKey = target.kind === 'build' ? `${target.x},${target.y},${target.z}` : `destroy:${target.block.id}`;
        if (inFlight.current.has(actionKey)) {
            // a removal that cannot be sent now must not stay hidden as if it were done
            if (target.kind === 'destroy') syncNow()?.unhide(target.block);
            return false;
        }
        inFlight.current.add(actionKey);
        const id = requestId();
        const startedTask = daily.capture();
        const now = Date.now();
        const rot = target.kind === 'build' && blockType(tid!)?.rotatable ? target.rot : 0;
        // D152: the build appears now; the server's answer replaces it with the stored block or takes it away
        let shown: SyncBlock | null = null;
        const debit = admin ? 0 : price;
        if (target.kind === 'build') {
            shown = { id: PENDING_BASE + ++pendingSeq.current, x: target.x, y: target.y, z: target.z, type: tid!, rot };
            syncNow()?.addPending(shown);
            if (soundRef.current) playBlockSound(placementSound(shown.type));
        } else {
            syncNow()?.hide(target.block.id);
            if (soundRef.current) playBlockSound('remove');
        }
        if (debit) {
            if (!serverWallet.current && live.current.state) serverWallet.current = { ...live.current.state.wallet, balance: live.current.state.wallet.balance + owed.current };
            owed.current += debit;
            showBalance();
        }
        // a free removal (D148) must reach the server before the minute of its block, with the grace, is over
        const freeUntil = target.kind === 'destroy' && !admin && price === 0 ? (ownBuilt.current.get(target.block.id) ?? now - WORLD.freeRemovalMs) + WORLD.freeRemovalMs + WORLD.freeRemovalGraceMs - 5000 : Infinity;
        const step = steps.add(target.kind, shown ?? (target as { block: Block }).block, Math.min(now + REMOVAL_WAIT_MS, freeUntil));
        showUndo();
        lookAgain();
        // once per change, whichever way its answer went (the balance shown follows the newest server wallet)
        let settled = false;
        // the temporary id (the shown block may take its real id in place, see confirmPending)
        const shownId = shown?.id ?? 0;
        const settle = () => {
            if (settled) return;
            settled = true;
            if (shown) syncNow()?.dropPending(shownId);
            owed.current -= debit;
            if (debit) showBalance();
        };
        const requestOf = (quotedPrice = price) => changeRequest(target, { requestId: id, type: tid, rot, admin }, quotedPrice);
        const send = (quotedPrice = price): Promise<WorldActionResult> => {
            const request = requestOf(quotedPrice);
            return request.kind === 'build' ? worldBuild(request.body) : worldDestroy(request.body);
        };
        step.requestId = id;
        step.onDrop = () => {
            settle();
            unanswered.current.delete(step);
            inFlight.current.delete(actionKey);
            if (target.kind === 'destroy') {
                syncNow()?.unhide(target.block);
                if (soundRef.current) playBlockSound(placementSound(target.block.type));
            }
            // D191: the letters taken off here at once are read again
            if (tid && blockType(tid)?.letters) refreshOwnLetters.current();
            lookAgain();
        };
        unanswered.current.set(step, requestOf());
        step.done = enqueue(async () => {
            await step.go;
            if (step.state === 'dropped') return false;
            await sendGap();
            // (dropped in that moment)
            if ((step.state as Step['state']) === 'dropped') return false;
            steps.sent(step);
            refreshUndo();
            const stamp = ++seq.current.sent;
            const balanceBefore = serverWallet.current?.balance;
            let attemptedPrice = price;
            try {
                const sendWithRetry = (quotedPrice: number) => withRetry(() => send(quotedPrice));
                const res = await sendWithRetry(price).catch((e: unknown) => {
                    const revised = e instanceof ApiRequestError && e.code === 'PRICE_CHANGED'
                        ? (e.details as { price?: unknown } | null)?.price
                        : undefined;
                    // A fresh quote may be cheaper when an owned block arrived through the poll.
                    // A higher price needs a new click with that price visible.
                    if (!admin && typeof revised === 'number' && Number.isSafeInteger(revised) && revised > 0 && revised < price) {
                        attemptedPrice = revised;
                        return sendWithRetry(revised);
                    }
                    throw e;
                });
                // the block shown at once becomes the stored one in place (no second rebuild of the map)
                if (shown) syncNow()?.confirmPending(shownId, res.change);
                settle();
                // D243: from now on the server takes it back (also when the map was left meanwhile)
                if (target.kind === 'build') steps.stored(step, { id: res.change[7], x: res.change[2], y: res.change[3], z: res.change[4], type: res.change[5], rot: res.change[6] }, Date.now());
                const sync = syncNow();
                if (!sync) return true;
                sync.applyOwn(res.change);
                applyServer(stamp, res.wallet, res.figures);
                setEditedWorld(true);
                if (target.kind === 'build') placed({ target, tid: tid!, res, sync, step, startedTask, admin });
                else removed(target.block, res, balanceBefore, sync);
                lookAgain();
                return true;
            } catch (e) {
                settle();
                steps.forget(step);
                refreshUndo();
                const sync = syncNow();
                if (!sync) return false;
                const code = e instanceof ApiRequestError ? e.code : 'NETWORK';
                const d = (e instanceof ApiRequestError ? e.details : null) as { price?: number } | null;
                if (target.kind === 'destroy') {
                    if (code === 'PRICE_CHANGED' && typeof d?.price === 'number' && Number.isSafeInteger(d.price) && d.price > 0)
                        revisedRemovalPrices.current.set(target.block.id, d.price);
                    bringBack(target.block);
                } else if (code === 'PRICE_CHANGED' && tid) {
                    const support = supportOf(tid, target.x, target.y, target.z, rot);
                    if (support) takenUp.current.add(support.id);
                }
                lookAgain();
                const progress = code === 'BLOCK_LOCKED' && e instanceof ApiRequestError ? (e.details as { progress?: UnlockProgress } | null)?.progress : undefined;
                if (progress) setState((s) => (s ? { ...s, progress } : s));
                show(refusedNotice(code, e, { target, price: attemptedPrice, signedIn: !!live.current.state?.signedIn, lock: () => lockOf(tid, { progress: progress ?? NO_PROGRESS }), fmt, t }));
                // the map was not what this page thought: catch up
                if (
                    ['CELL_OCCUPIED', 'STALE_TARGET', 'FOUNDATION_IN_USE', 'NO_ADJACENT_LAND', 'NO_FOUNDATION', 'NO_SUPPORT', 'FIRST_BLOCK_AT_CENTRE'].includes(
                        code,
                    )
                )
                    void sync.poll().catch(() => {});
                if (target.kind === 'destroy') flashBlockers(engineRef.current, sync, target.block, code);
                // D151: the price depends on whose blocks are around; a mismatch means this page missed something: learn the map again
                if (code === 'PRICE_CHANGED') void sync.poll().catch(() => {});
                if (code === 'PLOT_TAKEN') { fetchWorldHome().then(setHome).catch(() => {}); refreshPlots.current(); }
                if (code === 'PRICE_CHANGED' || code === 'NOT_ENOUGH_POINTS') {
                    const again = ++seq.current.sent;
                    void fetchWorldState()
                        .then((st) => applyServer(again, st.wallet, st.figures))
                        .catch(() => {});
                }
                return false;
            } finally {
                unanswered.current.delete(step);
                inFlight.current.delete(actionKey);
            }
        });
        return step.done;
    };

    const takeBack = async () => {
        const sync = syncRef.current;
        const open = steps.open(Date.now());
        const entry = open[open.length - 1];
        if (!undo || !sync || !entry) return setUndo(null);
        // not sent yet: it goes without a trace
        if (steps.drop(entry)) return showUndo();
        // stored, or on its way (only a build can be: a removal leaves the history when it goes): then its answer comes first
        const answered = entry.state !== 'sent';
        steps.forget(entry);
        // Keep the request ID if the response is lost, so a retry can recover a committed undo.
        const undoRequestId = entry.undoRequestId ??= requestId();
        showUndo();
        // its place among the changes is taken now, in the order of the presses: a closing page hands it over
        unanswered.current.set(undoRequestId, answered || !entry.requestId
            ? { kind: 'undo', body: { requestId: undoRequestId, actionId: entry.block.id } }
            : { kind: 'undo-of', body: { requestId: undoRequestId, build: entry.requestId } });
        const takeOff = () => {
            if (syncRef.current !== sync) return;
            sync.hide(entry.block.id);
            if (soundRef.current) playBlockSound('remove');
            lookAgain();
        };
        if (answered) takeOff();
        else void entry.done.then((ok) => (ok ? takeOff() : unanswered.current.delete(undoRequestId)));
        await undoInTurn(enqueue, entry, async () => {
            await sendGap();
            const stamp = ++seq.current.sent;
            try {
                const res = await worldUndo({ requestId: undoRequestId, actionId: entry.block.id });
                // the map was left meanwhile: the server has done it, there is nothing to show
                if (syncRef.current !== sync) return;
                sync.forget(entry.block.id);
                sync.applyOwn(res.change);
                daily.removed(entry.block.id);
                ownBuilt.current.delete(entry.block.id);
                applyServer(stamp, res.wallet, res.figures);
                setEditedWorld(true);
                restoreProject.current(entry.block.id);
                // D191: an undone rare piece gives its letters back
                if (blockType(entry.block.type)?.letters) refreshOwnLetters.current();
            } catch (e) {
                if (syncRef.current !== sync) return;
                bringBack(entry.block);
                const retryable = !(e instanceof ApiRequestError) || e.status === 0 || e.status === 429 || e.status >= 500;
                if (retryable && Date.now() - entry.storedAt < WORLD.freeRemovalMs) {
                    steps.restore(entry);
                    showUndo();
                }
                const code = e instanceof ApiRequestError ? e.code : 'NETWORK';
                show({ key: t(`world.errors.${code}`, { defaultValue: '' }) ? `world.errors.${code}` : 'world.errors.generic', tone: 'bad' });
            } finally {
                unanswered.current.delete(undoRequestId);
            }
            lookAgain();
        });
    };

    // D163: Ctrl+Z (Cmd+Z) presses the Undo button while it is shown
    const takeBackRef = useRef<() => boolean>(() => false);
    takeBackRef.current = () => {
        if (!undo) return false;
        void takeBack();
        return true;
    };

    return { act, isMine, placeTag, preview, takeBack, takeBackRef, targetOf, undo };
}
