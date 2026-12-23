import { useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { useTranslation } from 'react-i18next';
import type { WorldActionResult, WorldBlockInfo, WorldFigures, WorldHomeState, WorldState, WorldWallet } from '@typeguru/contracts';
import { WORLD_GUEST_BUILD_LIMIT, blockType, buildFactor, floatingAfter, isLandBump, buildPrice, chunkOf, destroyPrice, isProtectedType, isWallDecor, letterPayment, mayTakeOffBuilding, placementError, removalError, removalKind, removalPrice, REMOVAL_FACTOR, wallBehind, wallRot, wallRotAt, WORLD, type LetterPrice, type NeighbourAt, type UnlockProgress, type TreeSpecies } from '@typeguru/core';
import { ApiRequestError, fetchWorldHome, fetchWorldState, worldBuild, worldDestroy, worldUndo } from '../api';
import { useDailyTask, previewDaily } from './goals/useDailyTask';
import { placementSound, playBlockSound } from './blockSounds';
import { currentLocale } from '../i18n';
import { WorldEngine, type Block, type Hover } from './engine';
import { communityHint, communityOptedOut, communityTurn, inActiveCommunity, restrictionOf } from './communityView';
import { isPendingId, PENDING_BASE, WorldSync, type SyncBlock } from './sync';
import { centreOf, liftOf, type TryPlan } from './homeFit';
import type { GuideProject } from './guide';
import { PreviewHome, type HoverLine, type LiveView, type Target, type Notice, RECENT_BLOCKS, RECENT_KEY, DESTROY_KEY, FIRST_KEY, type TryTarget, UNDO_SECONDS, UNDO_BUILDS, BUILD_UNDO_SECONDS, store, requestId, NO_PROGRESS } from './worldPageConfig';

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
    seq: RefObject<{ sent: number; applied: number }>;
    owed: RefObject<number>;
    serverWallet: RefObject<WorldWallet | null>;
    showBalance: () => void;
    applyServer: (stamp: number, wallet: WorldWallet, figures: WorldFigures) => void;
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
    plotTrees: ReadonlyArray<{ species: TreeSpecies; stage: number; x: number; z: number }>;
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
 * TypeWorld's paid changes (D127, D144, D148, D151, D152): what the pointer would build or remove and at what price, the preview of it,
 * the click that makes it, the queue that sends changes to the server one after another, the delayed removal, and Undo (also Ctrl+Z).
 */
export function useWorldChanges(deps: WorldChangesDeps) {
    const { t } = useTranslation();
    const { albumHaveRef, applyServer, cursor, daily, dismissInvite, engineRef, fmt, guidePlan, home, inFlight, infosRef, inviteDismissed, lastHover, live, lockOf, mine, onHover, ordinaryGuide, owed, plotTrees, projectBuild, rareShort, refreshOwnLetters, refreshPlots, restoreProject, seq, serverWallet, setAlbumHave, setEditedWorld, setFirstBlock, setHome, setHoverLine, setPriceTag, setRecent, setState, setWarnDestroy, shiftRef, show, showBalance, soundRef, syncRef, tryTarget } = deps;
    // the last own build can be taken back for a few seconds (D127)
    // D144: and the last removal, which waits that long before it is sent (actionId: the block id)
    // D152: up to UNDO_BUILDS own builds are taken back one after another (count: how many are left)
    const [undo, setUndo] = useState<{ kind: 'build' | 'destroy'; actionId: number; left: number; count?: number } | null>(null);
    const undoable = useRef<Array<{ block: SyncBlock; at: number; undoRequestId?: string }>>([]);
    const queue = useRef<Promise<unknown>>(Promise.resolve());
    const unanswered = useRef(0);
    const pendingSeq = useRef(0);


    const targetOf = (h: Hover): Target | null => {
        const { mode: m } = live.current;
        if (!h) return null;
        if (m === 'build' && !live.current.typeId) return null;
        if (m === 'destroy') return h.kind === 'block' ? { kind: 'destroy', block: h.block } : null;
        const { rot: r, typeId: id } = live.current;
        if (h.kind === 'water') return { kind: 'build', x: h.x, y: 0, z: h.z, rot: r };
        const cell = (x: number, y: number, z: number, facing: number | null): Target => {
            // D143: wall decor faces away from the wall it was pointed at, or turns to a wall next to the cell
            const engine = engineRef.current;
            // D211: the right block of the community idea's cell takes the blueprint's turn by itself
            const turn = id ? communityTurn(x, y, z, id) : null;
            if (turn !== null) return { kind: 'build', x, y, z, rot: turn };
            if (!isWallDecor(id ?? undefined) || !engine) return { kind: 'build', x, y, z, rot: r };
            const map = { has: engine.has, typeAt: (a: number, b: number, c: number) => engine.blockAt(a, b, c)?.type };
            return { kind: 'build', x, y, z, rot: facing ?? wallRotAt(map, x, y, z, r, id ?? undefined) };
        };
        // Shift: the cell under the block (under a canopy, which the camera cannot see from below)
        if (shiftRef.current) return h.block.y >= 2 ? cell(h.block.x, h.block.y - 1, h.block.z, null) : null;
        const [nx, ny, nz] = h.normal;
        const y = h.block.y + ny;
        if (y < 0 || y > WORLD.maxY) return null;
        // a cutaway: building goes on in the layers shown, never in the hidden ones above
        const cut = engineRef.current?.cut;
        if (cut != null && y > cut) return null;
        return cell(h.block.x + nx, y, h.block.z + nz, ny === 0 ? wallRot(nx, nz) : null);
    };

    /** why the target cannot be done (null: it can), from what this page knows; the server decides */
    const refusal = (target: Target): string | null => {
        const engine = engineRef.current;
        const { typeId: id, state: s } = live.current;
        if (!engine || !s) return 'LOADING';
        if (target.kind === 'build' && !id) return 'LOADING';
        const cell = target.kind === 'build' ? target : target.block;
        if (target.kind === 'build' || cell.y === 0) {
            const atTree = (tree: { x: number; z: number }) => tree.x === cell.x && tree.z === cell.z;
            if ((home?.tree && atTree(home.tree)) || plotTrees.some(atTree)) return 'HOME_FIXTURE';
        }
        const map = {
            has: engine.has,
            land: s.figures.land,
            typeAt: (x: number, y: number, z: number) => engine.blockAt(x, y, z)?.type,
            rotAt: (x: number, y: number, z: number) => engine.blockAt(x, y, z)?.rot,
            decorRots: engine.decorRots,
        };
        // D211: the shared rule of core, the Worker's too: a monument's land or zone, a finished community building, the island of the idea being built
        const shared = restrictionOf((x, z) => engine.isReserved(x, z), live.current.adminOn, { kind: target.kind, x: cell.x, y: cell.y, z: cell.z, type: id ?? undefined });
        if (shared) return shared.code;
        // D215, D219: a protected piece goes only by its builder, the owner of the building it stands on, or admin mode (the Worker's rule)
        if (target.kind === 'destroy' && !live.current.adminOn && isProtectedType(target.block.type) && !isMine(target.block.id) && !isPendingId(target.block.id)) {
            const under = engine.blockAt(cell.x, cell.y - 1, cell.z);
            const below = neighbours(cell.x, cell.y - 1, cell.z);
            if (!mayTakeOffBuilding(target.block, below && under && { ...below, type: under.type })) return 'PROTECTED_BLOCK';
        }
        // D226: a newcomer's land on top of land is nearly always a bump left by mistake (the Worker's rule)
        if (target.kind === 'build' && !live.current.adminOn && !inActiveCommunity(target.x, target.z) && isLandBump(id!, target.y, s.wallet.built)) return 'LAND_ON_LAND';
        if (target.kind === 'build') return placementError(map, id!, target.x, target.y, target.z, blockType(id!)?.rotatable ? target.rot : 0, live.current.adminOn);
        return removalError(map, target.block.x, target.block.y, target.block.z);
    };
    /** D148: one's own block of the last minute is taken back for free (the server allows a little more, for the wait before sending) */
    const ownBuilt = useRef(new Map<number, number>());
    const revisedRemovalPrices = useRef(new Map<number, number>());
    const freeRemoval = (block: Block): boolean => {
        const built = ownBuilt.current.get(block.id);
        if (built !== undefined) return Date.now() - built < WORLD.freeRemovalMs;
        const known = infosRef.current[block.id];
        return Boolean(known && known !== 'gone' && known.mine && Date.now() - Date.parse(known.createdAt) < WORLD.freeRemovalMs);
    };
    const isMine = (id: number): boolean => {
        if (mine.current.has(id) || ownBuilt.current.has(id)) return true;
        const known = infosRef.current[id];
        return Boolean(known && known !== 'gone' && known.mine);
    };
    /** D151: the blocks around a change as this person sees them (whose they are and in which order they were built) */
    const neighbours: NeighbourAt = (x, y, z) => {
        const b = engineRef.current?.blockAt(x, y, z);
        // a block still waiting for its answer (a pending id) is this person's own: the server will have it as theirs when the next one arrives
        return b ? { id: b.id, mine: isPendingId(b.id) || isMine(b.id) } : undefined;
    };
    /** D226: a building its author left, as far as this page has looked at the block (the server charges the plain price whatever is shown) */
    const isOpen = (block: { id: number } | undefined): boolean => {
        const known = block && !takenUp.current.has(block.id) && infosRef.current[block.id];
        return Boolean(known && known !== 'gone' && known.open);
    };
    /** the blocks whose author turned out to be back: the server refused the plain price of a build on them */
    const takenUp = useRef(new Set<number>());
    /** the block a build is priced by (core buildFactor): the wall a decoration hangs on, for anything else the block under it */
    const supportOf = (typeId: string, x: number, y: number, z: number, rot: number): Block | undefined => {
        const [dx, dz] = wallBehind(rot);
        return isWallDecor(typeId) ? engineRef.current?.blockAt(x + dx, y, z + dz) : engineRef.current?.blockAt(x, y - 1, z);
    };
    /** the price this page expects and its multiplier of the build price (null: free or admin, no multiplier shown) */
    const quoteOf = (target: Target): { price: number; factor: number | null } => {
        if (live.current.adminOn) return { price: 0, factor: null };
        if (target.kind === 'destroy') {
            const bt = blockType(target.block.type);
            if (freeRemoval(target.block)) return { price: 0, factor: null };
            if (!bt) return { price: 0, factor: null };
            const revised = revisedRemovalPrices.current.get(target.block.id);
            if (revised !== undefined) return { price: revised, factor: null };
            const kind = removalKind(target.block, isMine(target.block.id), neighbours);
            if (kind === 'foreign' && isOpen(target.block)) return { price: bt.cost, factor: 1 };
            return { price: removalPrice(bt, kind), factor: REMOVAL_FACTOR[kind] };
        }
        const bt = live.current.typeId ? blockType(live.current.typeId) : undefined;
        if (!bt) return { price: 0, factor: null };
        // D211: a cell of the community idea costs the plain price (everybody builds it together)
        const rot = bt.rotatable ? target.rot : 0;
        const factor = inActiveCommunity(target.x, target.z) || isOpen(supportOf(bt.id, target.x, target.y, target.z, rot)) ? 1 : buildFactor(bt.id, target.x, target.y, target.z, rot, neighbours);
        return { price: buildPrice(bt) * factor, factor };
    };
    const priceOf = (target: Target): number => quoteOf(target).price;
    const factorText = (f: number) => (f === 0.5 ? '\u00bd' : String(f));
    const placeTag = (el: HTMLElement) => {
        const at = cursor.current;
        if (!at) return;
        el.style.transform = `translate(${at.x + 14}px, ${at.y + 14}px)`;
    };

    const preview = (target: Target | null) => {
        const engine = engineRef.current;
        if (!engine) return;
        if (!target) {
            engine.setGhost(null);
            setHoverLine(null);
            setPriceTag(null);
            return;
        }
        const why = refusal(target);
        const { price, factor } = quoteOf(target);
        // D191: a rare piece is paid with album letters (and 1 point)
        const rare = target.kind === 'build' && !live.current.adminOn ? blockType(live.current.typeId ?? '')?.letters : undefined;
        const short = (live.current.state?.wallet.balance ?? 0) < price || (!!rare && !letterPayment(albumHaveRef.current, rare));
        // D151: the real price at the pointer, the multiplier in brackets (an admin's change shows "admin")
        setPriceTag(
            why || !cursor.current
                ? null
                : rare
                  ? { text: t('world.rare.tag', { total: fmt(rare.total) }), bad: short }
                  : { text: `${fmt(price)}${live.current.adminOn ? ' (admin)' : factor !== null ? ` (\u00d7${factorText(factor)})` : ''}`, bad: short },
        );
        if (target.kind === 'build') {
            engine.setGhost({
                x: target.x,
                y: target.y,
                z: target.z,
                type: live.current.typeId ?? undefined,
                rot: target.rot,
                tone: why || short ? 'bad' : 'ok',
            });
            setHoverLine(
                why
                    ? why === 'COMMUNITY_BLUEPRINT'
                        ? communityHint(target.x, target.y, target.z, t)
                        : { key: `world.errors.${why}`, bad: true, at: [target.x, target.y, target.z] }
                    : rare
                      ? {
                            key: 'world.hover.buildLetters',
                            values: { name: t(`worldBlocks.${live.current.typeId ?? ''}`), total: fmt(rare.total), kinds: fmt(rare.kinds), x: target.x, y: target.y, z: target.z },
                            bad: short,
                        }
                      : {
                          key: 'world.hover.build',
                          values: { name: t(`worldBlocks.${live.current.typeId ?? ''}`), price: fmt(price), x: target.x, y: target.y, z: target.z },
                          bad: short,
                      },
            );
        } else {
            const b = target.block;
            engine.setGhost({ x: b.x, y: b.y, z: b.z, rot: b.rot, tone: why ? 'bad' : 'destroy' });
            setHoverLine(
                why
                    ? { key: `world.errors.${why}`, bad: true, at: [b.x, b.y, b.z] }
                    : price === 0
                      ? { key: 'world.hover.destroyFree', values: { name: t(`worldBlocks.${b.type}`), x: b.x, y: b.y, z: b.z }, bad: false }
                      : { key: 'world.hover.destroy', values: { name: t(`worldBlocks.${b.type}`), price: fmt(price), x: b.x, y: b.y, z: b.z }, bad: true },
            );
        }
    };

    /** a removal refused (by this page or by the server): the blocks in the way flash with the light-blue frame, whichever of the three reasons it was */
    const flashBlockers = (block: Block, code: string) => {
        const engine = engineRef.current;
        if (!engine) return;
        const { x, y, z } = block;
        if (code === 'WOULD_FLOAT') {
            const hanging = floatingAfter(
                { has: (a, b, c) => Boolean(engine.blockAt(a, b, c)) },
                x, y, z,
                (a, c) => syncRef.current?.isLoaded(chunkOf(a), chunkOf(c)) ?? true,
            );
            for (const [fx, fy, fz] of hanging) engine.flash({ x: fx, y: fy, z: fz });
        } else if (code === 'FOUNDATION_IN_USE') {
            for (let h = y + 1; h <= WORLD.maxY + 1; h++) if (engine.blockAt(x, h, z)) engine.flash({ x, y: h, z });
        } else if (code === 'HOLDS_DECOR') {
            for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
                const d = engine.blockAt(x + dx, y, z + dz);
                const [bx, bz] = d && isWallDecor(d.type) ? wallBehind(d.rot) : [NaN, NaN];
                if (d && bx === -dx && bz === -dz) engine.flash({ x: d.x, y: d.y, z: d.z });
            }
        }
    };
    const act = async (target: Target) => {
        if (previewDaily || PreviewHome) return;
        const engine = engineRef.current;
        const sync = syncRef.current;
        const s = live.current.state;
        if (!engine || !sync || !s) return;
        // D152: a block shown before the server answered cannot be removed yet (Undo takes it back once it is stored)
        if (target.kind === 'destroy' && (isPendingId(target.block.id) || !engine.blockById(target.block.id))) return;
        if (!s.signedIn && target.kind === 'destroy' && !isMine(target.block.id))
            return show({ key: 'world.guestOwnOnly', tone: 'info' });
        if (!s.signedIn && target.kind === 'build' && s.wallet.built >= WORLD_GUEST_BUILD_LIMIT)
            return show({ key: 'world.guestLimit', tone: 'info', login: true });
        if (!s.canEdit) return show({ key: s.mode === 'read_only' ? 'world.errors.WORLD_READ_ONLY' : 'world.errors.WORLD_BLOCKED', tone: 'bad' });
        if (target.kind === 'destroy' && s.mode === 'no_destroy') return show({ key: 'world.errors.WORLD_DESTROY_OFF', tone: 'bad' });
        if (target.kind === 'destroy' && !store.get<boolean>(DESTROY_KEY, false)) {
            setWarnDestroy(true);
            return;
        }
        if (target.kind === 'build') {
            const waiting = pendingDestroy.current?.block;
            const flushing = flushDestroy();
            if (waiting && Math.abs(waiting.x - target.x) <= 1 && Math.abs(waiting.z - target.z) <= 1) {
                if ((await flushing) === false || syncRef.current !== sync) return;
            }
        }
        const why = refusal(target);
        if (why) {
            if (target.kind === 'destroy') flashBlockers(target.block, why);
            if (why === 'COMMUNITY_BLUEPRINT' && target.kind === 'build') {
                const hint = communityHint(target.x, target.y, target.z, t);
                return show({ key: hint.key, values: hint.values, tone: 'bad' });
            }
            return show({ key: `world.errors.${why}`, tone: 'bad' });
        }
        // Tile snapshots already supply owned IDs. The ordered server request validates the
        // quoted price and can recognise a free removal even if the block details were never opened.
        if (target.kind === 'destroy') return deferDestroy(target.block, priceOf(target), live.current.adminOn);
        // D167: a special piece needs its letters first (the server checks again).
        const lock = lockOf(live.current.typeId);
        if (lock) return show(lock);
        const price = priceOf(target);
        if (!live.current.adminOn && s.wallet.balance < price)
            return show({
                key: 'world.notEnough',
                values: { price: fmt(price), balance: fmt(s.wallet.balance), missing: fmt(price - s.wallet.balance) },
                tone: 'bad',
                practice: true,
            });
        // D191: a rare piece also takes letters from the album; they are taken off here at once (a quick second click sees the rest), and
        // the album is read again after the server's answer
        const rare = !live.current.adminOn ? blockType(live.current.typeId ?? '')?.letters : undefined;
        if (rare) {
            const pay = letterPayment(albumHaveRef.current, rare);
            if (!pay) return show(rareShort(rare));
            const left = { ...albumHaveRef.current };
            for (const [key, n] of Object.entries(pay)) left[key] = (left[key] ?? 0) - n;
            albumHaveRef.current = left;
            setAlbumHave(left);
        }
        await commit(target, price, live.current.typeId);
        if (rare) refreshOwnLetters.current();
    };


    /**
     * D144: a removal waits UNDO_SECONDS before it is sent, so a mistake is taken back for free: the block only disappears from this page
     * meanwhile. The next change, leaving the page or hiding it sends it at once (so later changes see the map the server will have).
     */
    const pendingDestroy = useRef<{ block: Block; price: number; admin: boolean; timer: ReturnType<typeof setTimeout> } | null>(null);
    const deferDestroy = (block: Block, price: number, admin: boolean) => {
        const sync = syncRef.current;
        if (!sync) return;
        // a removal still waiting is sent first: replacing it would leave its block hidden here and never removed (two quick removals)
        if (pendingDestroy.current) void flushDestroy();
        sync.hide(block.id);
        if (soundRef.current) playBlockSound('remove');
        const timer = setTimeout(() => void flushDestroy(), UNDO_SECONDS * 1000);
        pendingDestroy.current = { block, price, admin, timer };
        setUndo({ kind: 'destroy', actionId: block.id, left: UNDO_SECONDS });
        onHover.current(lastHover.current);
    };
    /** true: the removal went through; false: refused (its block is back); undefined: nothing was waiting */
    const flushDestroy = async (): Promise<boolean | undefined> => {
        const p = pendingDestroy.current;
        if (!p) return;
        pendingDestroy.current = null;
        clearTimeout(p.timer);
        setUndo((u) => (u?.kind === 'destroy' && u.actionId === p.block.id ? null : u));
        return commit({ kind: 'destroy', block: p.block }, p.price, null, p.admin);
    };
    const flushRef = useRef(flushDestroy);
    flushRef.current = flushDestroy;
    // leaving or hiding the page sends a waiting removal at once
    useEffect(() => {
        const onHide = () => {
            if (document.visibilityState === 'hidden') void flushRef.current();
        };
        const onLeave = () => void flushRef.current();
        document.addEventListener('visibilitychange', onHide);
        window.addEventListener('pagehide', onLeave);
        return () => {
            document.removeEventListener('visibilitychange', onHide);
            window.removeEventListener('pagehide', onLeave);
            void flushRef.current();
        };
    }, []);

    /** D152: runs the server part of changes one after another, in the order they were made */
    const enqueue = <T,>(job: () => Promise<T>): Promise<T> => {
        const next = queue.current.then(job, job);
        queue.current = next.catch(() => {});
        return next;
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
        // D151: an admin change names the plain price (the server charges nothing for it)
        const rot = target.kind === 'build' && blockType(tid!)?.rotatable ? target.rot : 0;
        // D152: the build appears now; the server's answer replaces it with the stored block or takes it away
        let shown: SyncBlock | null = null;
        const debit = target.kind === 'build' && !admin ? price : 0;
        if (target.kind === 'build') {
            shown = { id: PENDING_BASE + ++pendingSeq.current, x: target.x, y: target.y, z: target.z, type: tid!, rot };
            syncNow()?.addPending(shown);
            if (soundRef.current) playBlockSound(placementSound(shown.type));
            unanswered.current++;
            if (debit) {
                if (!serverWallet.current && live.current.state) serverWallet.current = { ...live.current.state.wallet, balance: live.current.state.wallet.balance + owed.current };
                owed.current += debit;
                showBalance();
            }
            onHover.current(lastHover.current);
        }
        // once per build, whichever way its answer went (the balance shown follows the newest server wallet)
        let settled = false;
        // the temporary id (the shown block may take its real id in place, see confirmPending)
        const shownId = shown?.id ?? 0;
        const settle = () => {
            if (!shown || settled) return;
            settled = true;
            syncNow()?.dropPending(shownId);
            unanswered.current--;
            owed.current -= debit;
            if (debit) showBalance();
        };
        const send = (quotedPrice = price): Promise<WorldActionResult> =>
            target.kind === 'build'
                ? worldBuild({
                      requestId: id,
                      x: target.x,
                      y: target.y,
                      z: target.z,
                      type: tid!,
                      rot,
                      price: admin ? buildPrice(blockType(tid!)!) : price,
                      ...(admin ? { admin: true } : {}),
                  })
                : admin
                  ? worldDestroy({ requestId: id, blockId: target.block.id, x: target.block.x, y: target.block.y, z: target.block.z, price: blockType(target.block.type)?.cost ?? 1, admin: true })
                  : // a free removal (D148) still names the own price: the server takes it back for free, or charges that if the minute has passed
                    worldDestroy({ requestId: id, blockId: target.block.id, x: target.block.x, y: target.block.y, z: target.block.z, price: quotedPrice || destroyPrice(blockType(target.block.type)!, true) });
        return enqueue(async () => {
            const stamp = ++seq.current.sent;
            const balanceBefore = serverWallet.current?.balance;
            let attemptedPrice = price;
            try {
                const sendWithRetry = async (quotedPrice: number): Promise<WorldActionResult> => {
                    try {
                        return await send(quotedPrice);
                    } catch (e) {
                        // A lost answer can be replayed with the same request ID.
                        if (!(e instanceof ApiRequestError) || e.status !== 0) throw e;
                        await new Promise((ok) => setTimeout(ok, 1500));
                        return send(quotedPrice);
                    }
                };
                const res = await sendWithRetry(price).catch((e: unknown) => {
                    const revised = e instanceof ApiRequestError && e.code === 'PRICE_CHANGED'
                        ? (e.details as { price?: unknown } | null)?.price
                        : undefined;
                    // A fresh quote may be cheaper when an owned block arrived through the poll.
                    // A higher price needs a new click with that price visible.
                    if (target.kind === 'destroy' && !admin && typeof revised === 'number' && Number.isSafeInteger(revised) && revised > 0 && revised < price) {
                        attemptedPrice = revised;
                        return sendWithRetry(revised);
                    }
                    throw e;
                });
                // the block shown at once becomes the stored one in place (no second rebuild of the map)
                if (shown) syncNow()?.confirmPending(shownId, res.change);
                settle();
                const sync = syncNow();
                if (!sync) return true;
                sync.applyOwn(res.change);
                applyServer(stamp, res.wallet, res.figures);
                setEditedWorld(true);
                if (target.kind === 'build') {
                    const blockId = res.change[7];
                    ownBuilt.current.set(blockId, Date.now());
                    mine.current.add(blockId);
                    if (!res.replayed) {
                        if (!inviteDismissed) dismissInvite();
                        if (ordinaryGuide && guidePlan && !tryTarget) {
                            const [cx, cz] = centreOf(guidePlan);
                            if (guidePlan.elements.some(e => e.required && e.y + liftOf(guidePlan, ordinaryGuide.anchor) === target.y
                                && e.x === target.x - ordinaryGuide.anchor.x + cx && e.z === target.z - ordinaryGuide.anchor.z + cz)) {
                                projectBuild.current = { project: ordinaryGuide, id: blockId };
                            }
                        }
                        // D152: one more build the Undo button can take back (the oldest of more than UNDO_BUILDS drops out)
                        const block: SyncBlock = { id: blockId, x: res.change[2], y: res.change[3], z: res.change[4], type: res.change[5], rot: res.change[6] };
                        if (!admin) daily.placed(block, startedTask, p =>
                            sync.isLoaded(chunkOf(p.x), chunkOf(p.z)) && engineRef.current?.blockById(p.id) == null);
                        undoable.current = [...undoable.current.filter((u) => u.block.id !== blockId), { block, at: Date.now() }].slice(-UNDO_BUILDS);
                        showBuildUndo();
                    }
                    // D151: after a person's very first block, a word about points and about other people's buildings (once)
                    if (!res.replayed && !admin && res.wallet.built === 1 && !store.get<boolean>(FIRST_KEY, false)) {
                        store.set(FIRST_KEY, true);
                        setFirstBlock(true);
                    }
                }
                if (target.kind === 'destroy') {
                    // D191: a rare piece taken back within its minute gives its letters back
                    if (blockType(target.block.type)?.letters) refreshOwnLetters.current();
                    sync.forget(target.block.id);
                    daily.removed(target.block.id);
                    restoreProject.current(target.block.id);
                    ownBuilt.current.delete(target.block.id);
                    revisedRemovalPrices.current.delete(target.block.id);
                    dropUndoable(target.block.id);
                    // the refund as the server made it (the price once paid), not as this page guessed it (builds still unanswered left aside)
                    const refund = res.wallet.balance - (balanceBefore ?? res.wallet.balance);
                    if (!res.replayed && refund > 0) show({ key: 'world.freeRemoved', values: { points: fmt(refund) }, tone: 'info' });
                }
                if (target.kind === 'build') {
                    const core = home?.core;
                    if (!admin && home?.status === 'pending' && core && target.x >= core[0] && target.x <= core[2] && target.z >= core[1] && target.z <= core[3]) {
                        void fetchWorldHome().then(updated => {
                            setHome(current => current?.status === 'pending' && current.key === home.key ? updated : current);
                            refreshPlots.current();
                        }).catch(() => {});
                    }
                    setRecent((list) => {
                        const next = [tid!, ...list.filter((x) => x !== tid)].slice(0, RECENT_BLOCKS);
                        store.set(RECENT_KEY, next);
                        return next;
                    });
                }
                onHover.current(lastHover.current);
                return true;
            } catch (e) {
                settle();
                const sync = syncNow();
                if (!sync) return false;
                const code = e instanceof ApiRequestError ? e.code : 'NETWORK';
                const d = (e instanceof ApiRequestError ? e.details : null) as { balance?: number; retryAt?: string; price?: number; solid?: boolean; limit?: number } | null;
                if (target.kind === 'destroy') {
                    if (code === 'PRICE_CHANGED' && typeof d?.price === 'number' && Number.isSafeInteger(d.price) && d.price > 0)
                        revisedRemovalPrices.current.set(target.block.id, d.price);
                    sync.unhide(target.block);
                } else if (code === 'PRICE_CHANGED' && tid) {
                    const support = supportOf(tid, target.x, target.y, target.z, rot);
                    if (support) takenUp.current.add(support.id);
                }
                onHover.current(lastHover.current);
                if (code === 'NOT_ENOUGH_POINTS')
                    show({
                        key: 'world.notEnough',
                        values: { price: fmt(attemptedPrice), balance: fmt(d?.balance ?? 0), missing: fmt(attemptedPrice - (d?.balance ?? 0)) },
                        tone: 'bad',
                        practice: true,
                    });
                else if (code === 'DESTROY_LIMIT')
                    show({
                        key: d?.solid ? 'world.errors.DESTROY_LIMIT_SOLID' : 'world.errors.DESTROY_LIMIT_AT',
                        values: {
                            n: fmt(d?.limit ?? 0),
                            time: d?.retryAt
                                ? new Date(d.retryAt).toLocaleString(currentLocale(), { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })
                                : '—',
                        },
                        tone: 'bad',
                    });
                else if (code === 'COMMUNITY_BLUEPRINT') {
                    const wanted = e instanceof ApiRequestError ? (e.details as { type?: string } | null)?.type : '';
                    if (communityOptedOut()) show({ key: 'world.errors.COMMUNITY_OPTED', tone: 'bad' });
                    else show({ key: wanted ? 'world.errors.COMMUNITY_BLUEPRINT' : 'world.errors.COMMUNITY_EMPTY', values: { name: wanted ? t(`worldBlocks.${wanted}`) : '' }, tone: 'bad' });
                }
                // D211 round 4: two people placed the same blueprint cell; the other one was first (this page's block was rolled back above)
                else if (code === 'CELL_OCCUPIED' && target.kind === 'build' && inActiveCommunity(target.x, target.z)) show({ key: 'world.errors.COMMUNITY_TAKEN', tone: 'bad' });
                else if (code === 'GUEST_BUILD_LIMIT') show({ key: 'world.guestLimit', tone: 'info', login: true });
                else if (code === 'GUEST_FOREIGN_DESTROY') show({ key: 'world.guestOwnOnly', tone: 'info' });
                else if (code === 'SIGN_IN_REQUIRED' && !live.current.state?.signedIn)
                    show({ key: 'world.guestPractise', tone: 'info', practice: true });
                else if (code === 'BLOCK_LOCKED') {
                    const lockInfo = e instanceof ApiRequestError ? (e.details as { progress?: UnlockProgress } | null) : null;
                    const known = lockInfo?.progress;
                    if (known) setState((s) => (s ? { ...s, progress: known } : s));
                    show(lockOf(tid, { progress: lockInfo?.progress ?? NO_PROGRESS }) ?? { key: 'world.errors.BLOCK_LOCKED', tone: 'bad' });
                }
                else show({ key: t(`world.errors.${code}`, { defaultValue: '' }) ? `world.errors.${code}` : 'world.errors.generic', tone: 'bad' });
                // the map was not what this page thought: catch up
                if (
                    ['CELL_OCCUPIED', 'STALE_TARGET', 'FOUNDATION_IN_USE', 'NO_ADJACENT_LAND', 'NO_FOUNDATION', 'NO_SUPPORT', 'FIRST_BLOCK_AT_CENTRE'].includes(
                        code,
                    )
                )
                    void sync.poll().catch(() => {});
                if (target.kind === 'destroy') flashBlockers(target.block, code);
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
                inFlight.current.delete(actionKey);
            }
        });
    };

    /** D152: the Undo button for the builds that can still be taken back (under a minute old), or none */
    const showBuildUndo = () => {
        const now = Date.now();
        undoable.current = undoable.current.filter((u) => now - u.at < WORLD.freeRemovalMs);
        const top = undoable.current[undoable.current.length - 1];
        // a removal waiting for its own seconds keeps the button
        if (pendingDestroy.current) return;
        setUndo(top ? { kind: 'build', actionId: top.block.id, left: BUILD_UNDO_SECONDS, count: undoable.current.length } : null);
    };
    const dropUndoable = (blockId: number) => {
        if (!undoable.current.some((u) => u.block.id === blockId)) return;
        undoable.current = undoable.current.filter((u) => u.block.id !== blockId);
        setUndo((u) => (u?.kind === 'build' ? (undoable.current.length ? { ...u, count: undoable.current.length } : null) : u));
    };

    // the undo button counts down and goes
    useEffect(() => {
        if (!undo) return;
        const timer = setTimeout(() => setUndo((u) => (u && u.actionId === undo.actionId ? (u.left > 1 ? { ...u, left: u.left - 1 } : null) : u)), 1000);
        return () => clearTimeout(timer);
    }, [undo]);
    const takeBack = async () => {
        const u = undo;
        const sync = syncRef.current;
        if (!u || !sync) return;
        setUndo(null);
        if (u.kind === 'destroy') {
            const p = pendingDestroy.current;
            if (!p || p.block.id !== u.actionId) return;
            pendingDestroy.current = null;
            clearTimeout(p.timer);
            sync.unhide(p.block);
            if (soundRef.current) playBlockSound(placementSound(p.block.type));
            onHover.current(lastHover.current);
            showBuildUndo();
            return;
        }
        // D152: the newest own build first; one still waiting for its answer is waited for (it is the newest)
        if (unanswered.current > 0) await queue.current;
        if (syncRef.current !== sync) return;
        const entry = undoable.current.pop();
        if (!entry) return;
        if (Date.now() - entry.at >= WORLD.freeRemovalMs) {
            undoable.current = [];
            return show({ key: 'world.errors.UNDO_EXPIRED', tone: 'bad' });
        }
        // Keep the request ID if the response is lost, so a retry can recover a committed undo.
        const undoRequestId = entry.undoRequestId ??= requestId();
        showBuildUndo();
        sync.hide(entry.block.id);
        if (soundRef.current) playBlockSound('remove');
        onHover.current(lastHover.current);
        await enqueue(async () => {
            const stamp = ++seq.current.sent;
            try {
                const res = await worldUndo({ requestId: undoRequestId, actionId: entry.block.id });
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
                sync.unhide(entry.block);
                const retryable = !(e instanceof ApiRequestError) || e.status === 0 || e.status === 429 || e.status >= 500;
                if (retryable && syncRef.current === sync && Date.now() - entry.at < WORLD.freeRemovalMs) {
                    undoable.current = [...undoable.current, entry]
                        .sort((a, b) => a.block.id - b.block.id)
                        .slice(-UNDO_BUILDS);
                    showBuildUndo();
                }
                const code = e instanceof ApiRequestError ? e.code : 'NETWORK';
                show({ key: t(`world.errors.${code}`, { defaultValue: '' }) ? `world.errors.${code}` : 'world.errors.generic', tone: 'bad' });
            }
            onHover.current(lastHover.current);
        });
    };

    // D163: Ctrl+Z (Cmd+Z) presses the Undo button while it is shown
    const takeBackRef = useRef<() => boolean>(() => false);
    takeBackRef.current = () => {
        if (!undo) return false;
        void takeBack();
        return true;
    };

    return { act, isMine, pendingDestroy, placeTag, preview, takeBack, takeBackRef, targetOf, undo };
}
