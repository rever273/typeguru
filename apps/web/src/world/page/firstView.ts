import type { Dispatch, RefObject, SetStateAction } from 'react';
import type { WorldState, WorldWallet } from '@typeguru/contracts';
import { WORLD } from '@typeguru/core';
import { fetchHomePlaque, fetchWorldHome, fetchWorldState } from '../../api';
import type { CameraView, WorldEngine } from '../engine';
import type { TileKey, WorldSync } from '../sync';
import { centreOfPlot, earlyOpening, goCoast, goHome, homeAnswer, openingView, savedTurn } from '../worldCamera';
import { CAMERA_KEY, ENTRY_KEY, HOME_AT_KEY, HOME_TILES_KEY, OPENING_MS, seedOf, store, TILES_KEY, type Notice, type Opening } from '../worldPageConfig';

/** the first opening of the world: its loading line and where the first view stands */

/** how far the opening has come (shared by its steps and the page's cleanup) */
export interface OpeningRun {
    closed: boolean;
    /** the loading line: 'connect' until the state, 'map' until the chunks in view are known (after the first view is placed),
     * 'draw' until their meshes are built; given up after OPENING_MS whatever happens (a failed chunk waits for its retry) */
    phase: Opening['step'];
    /** the first view is placed: from now on it is worth remembering */
    placed: boolean;
    /** the view opened at the account's own home */
    atHome: boolean;
}

/** drives the loading line until the first view is drawn; returns its timer */
export function showProgress({ engine, sync, run, setLoading, onDrawn }: {
    engine: WorldEngine;
    sync: WorldSync;
    run: OpeningRun;
    setLoading: Dispatch<SetStateAction<Opening | null>>;
    onDrawn: () => void;
}): ReturnType<typeof setInterval> {
    let mostLeft = 0;
    const openedAtMs = performance.now();
    const show = (step: Opening['step'], share: number) =>
        setLoading((prev) => (prev && prev.step === step && Math.abs(prev.share - share) < 0.02 ? prev : { step, share }));
    const timer = setInterval(() => {
        if (run.closed) return;
        const late = performance.now() - openedAtMs > OPENING_MS;
        if (run.phase === 'connect') return show('connect', 0.08);
        if (run.phase === 'map') {
            if (!run.placed && !late) return show('map', 0.15);
            const keys = engine.visibleChunks();
            const known = keys.filter(([cx, cz]) => sync.isLoaded(cx, cz)).length;
            if (known < keys.length && !late) return show('map', 0.15 + (0.55 * known) / keys.length);
            run.phase = 'draw';
        }
        const left = engine.pendingRebuild;
        mostLeft = Math.max(mostLeft, left);
        if (!engine.rebuilding || late) {
            clearInterval(timer);
            setLoading(null);
            engine.constructionFromNewest();
            onDrawn();
            return;
        }
        show('draw', 0.7 + 0.3 * (mostLeft ? 1 - left / mostLeft : 1));
    }, 120);
    return timer;
}

/** places the first view: at a link's target, the own home, the remembered place, the newest own block or the coast, in this order */
export function openFirstView({ engine, sync, run, progress, host, offer, directLink, serverWallet, setState, setLoading, setFailed, show, openHomeIdeas }: {
    engine: WorldEngine;
    sync: WorldSync;
    run: OpeningRun;
    progress: ReturnType<typeof setInterval>;
    host: RefObject<HTMLDivElement | null>;
    offer: boolean;
    /** set when the address names a place or a goal */
    directLink: RefObject<boolean>;
    serverWallet: RefObject<WorldWallet | null>;
    setState: (s: WorldState) => void;
    setLoading: Dispatch<SetStateAction<Opening | null>>;
    setFailed: (why: 'load') => void;
    show: (n: Notice) => void;
    openHomeIdeas: () => void;
}): void {
    const saved = store.get<CameraView | null>(CAMERA_KEY, null);
    const hasSaved = !!saved && Number.isFinite(saved.x);
    const homeWanted = store.get<boolean>(ENTRY_KEY, false);
    // A reload: the remembered place at once, from the tiles this browser keeps, while the server is still being asked. A link to a
    // place, or a home whose place is not known yet, waits for the server as before.
    const homeAt = homeWanted ? store.get<[number, number] | null>(HOME_AT_KEY, null) : null;
    const opening = earlyOpening({ search: window.location.search, offer: !!offer, homeWanted, homeAt, saved, height: host.current!.clientHeight });
    const early = opening?.at ?? null;
    if (opening) {
        engine.setView(opening.view);
        void sync.warm(store.get<TileKey[]>(early === 'home' ? HOME_TILES_KEY : TILES_KEY, []));
    }
    void (async () => {
        try {
            const s = await fetchWorldState(!saved);
            if (run.closed) return;
            sync.begin(s.revision);
            serverWallet.current = s.wallet;
            setState(s);
            run.phase = 'map';
            // D168: "Look" on the practice page opens the world at a shared monument (?x=..&z=..)
            const asked = new URLSearchParams(window.location.search);
            const ax = Number(asked.get('x'));
            const az = Number(asked.get('z'));
            const ay = Number(asked.get('y'));
            const inWorld = (v: number) => Number.isSafeInteger(v) && Math.abs(v) <= WORLD.maxXZ;
            // the place is used once: a reload opens the saved view again
            const linkKey = asked.get('home');
            directLink.current = offer || asked.has('goal') || asked.has('x') || asked.has('z') || linkKey !== null;
            if (offer) openHomeIdeas();
            if (directLink.current) window.history.replaceState(window.history.state, '', window.location.pathname);
            // TG_013 stage 7: a home link (its opaque key) or, with the preference on, the account's own home; a link that no longer leads anywhere says so
            let homeTarget: [number, number] | null = null;
            if (linkKey !== null && !(asked.has('x') && asked.has('z'))) {
                if (/^[0-9a-f]{24}$/.test(linkKey)) homeTarget = await fetchHomePlaque(linkKey).then((p) => centreOfPlot(p.plot)).catch(() => null);
                if (!homeTarget) show({ key: 'world.myHome.gone', tone: 'info' });
            } else if (!directLink.current && s.signedIn && homeWanted) {
                const answer = homeAnswer(await fetchWorldHome().catch(() => null), early, homeAt);
                homeTarget = answer.target;
                if (answer.remember !== undefined) store.set(HOME_AT_KEY, answer.remember);
                run.atHome = !!homeTarget;
            } else if (!s.signedIn) store.set(HOME_AT_KEY, null);
            if (run.closed) return;
            if (asked.has('x') && asked.has('z') && inWorld(ax) && inWorld(az)) {
                await goHome(engine, sync, [ax, az]);
                // the person's own block: framed in gold until the page closes
                if (asked.has('y') && Number.isSafeInteger(ay) && ay >= 0 && ay <= WORLD.maxY) engine.mark({ x: ax, y: ay, z: az });
            }
            else if (homeTarget) {
                // there already, and the person may have moved on meanwhile
                if (early !== 'home' || homeAt![0] !== homeTarget[0] || homeAt![1] !== homeTarget[1]) await goHome(engine, sync, homeTarget, savedTurn(saved));
            }
            else if (early === 'saved') { /* placed before the server answered */ }
            else if (hasSaved) engine.setView(openingView(saved!, host.current?.clientHeight ?? 0));
            // D151: a builder's first view opens at their newest block, wherever the world has grown since
            else if (s.home) await goHome(engine, sync, s.home);
            else await goCoast(engine, sync, s, seedOf());
            // left while the ground was loading: the cleanup has been, nothing may start after it
            if (run.closed) return;
            run.placed = true;
            sync.start();
        } catch {
            clearInterval(progress);
            if (!run.closed) {
                setLoading(null);
                setFailed('load');
            }
        }
    })();
}
