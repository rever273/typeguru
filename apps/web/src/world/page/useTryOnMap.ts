import { useEffect, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { useTranslation } from 'react-i18next';
import type { WorldHomeState, WorldState } from '@typeguru/contracts';
import { chunkOf, isGround, type HomeRecipe } from '@typeguru/core';
import { ApiRequestError, startWorldHome } from '../../api';
import { inShared } from '../communityView';
import type { Hover, WorldEngine } from '../engine';
import type { GuideProject } from '../guide';
import { centreOf, evaluateFit, standLevel, type FitWorld, type PlanAnchor } from '../homeFit';
import { IDEAS, type IdeaTab } from '../ideas';
import type { WorldSync } from '../sync';
import type { GuideProjects } from './useGuideProjects';
import type { Trial } from './useTrial';
import type { WorldListeners } from './useWorldEngine';
import type { WorldPlots } from './useWorldPlots';
import { requestId, sameValue, store, TRY_KEY, type Notice, type Opening, type TryTarget } from '../worldPageConfig';

/** the ground cell of what is under the pointer */
export const anchorOf = (h: Hover): { x: number; z: number } | null => (h?.kind === 'block' ? { x: h.block.x, z: h.block.z } : h?.kind === 'water' ? { x: h.x, z: h.z } : null);

/** a design tried on the map: it follows the pointer, is checked against the world and becomes a building to follow or the own home */
export function useTryOnMap({ engineRef, syncRef, state, balanceNow, trial, guides, plots, isMine, onHover, lastHover, clearPreview, setHome, setIdeasOpen, setIdeasTab, show, onNavigate }: {
    engineRef: RefObject<WorldEngine | null>;
    syncRef: RefObject<WorldSync | null>;
    state: WorldState | null;
    balanceNow: number;
    trial: Trial;
    guides: GuideProjects;
    plots: WorldPlots;
    isMine: (id: number) => boolean;
    onHover: WorldListeners['onHover'];
    lastHover: RefObject<Hover>;
    /** takes the chosen cell, its ghost, price and line away */
    clearPreview: () => void;
    setHome: Dispatch<SetStateAction<WorldHomeState | null>>;
    setIdeasOpen: (open: boolean) => void;
    setIdeasTab: (tab: IdeaTab) => void;
    show: (n: Notice) => void;
    onNavigate: (path: string) => void;
}) {
    const { t } = useTranslation();
    const { draft, setDraft, tryTarget, setTryTarget, tryRot, setTryRot, tryAnchor, setTryAnchor, setTryReport, pinned, setPinned, tryPlan } = trial;
    const { projects, saveProjects, full, homeGuide, setHomeGuide } = guides;
    const { refreshPlots } = plots;
    const startTry = (target: TryTarget, at?: PlanAnchor, rot?: number) => {
        const engine = engineRef.current;
        clearPreview();
        if (rot !== undefined) setTryRot(rot);
        setTryAnchor(at ?? (engine ? { x: Math.round(engine.view.x), z: Math.round(engine.view.z) } : { x: 0, z: 0 }));
        setPinned(false);
        setTryTarget(target);
        setIdeasOpen(false);
    };
    const cancelTry = () => {
        setTryTarget(null);
        setTryReport(null);
        engineRef.current?.setPlanGhost(null);
        onHover.current(lastHover.current);
    };
    const returnToIdeas = () => {
        if (starting) return;
        setIdeasTab(tryTarget?.kind === 'idea' ? IDEAS.find(i => i.id === tryTarget.id)?.effort ?? 'simple' : 'home');
        cancelTry();
        setIdeasOpen(true);
    };
    const rotateTry = () => {
        if (starting) return;
        if (tryTarget?.kind === 'home') setDraft({ ...draft, rot: ((draft.rot + 1) & 3) as HomeRecipe['rot'] });
        else setTryRot((v) => (v + 1) & 3);
    };
    const nudgeTry = (dx: number, dz: number) => {
        if (starting) return;
        if (!tryAnchor) return;
        const next = { ...tryAnchor, x: tryAnchor.x + dx, z: tryAnchor.z + dz };
        setPinned(fitAt(next)?.tone === 'ok');
        setTryAnchor(next);
    };
    // an ordinary plan becomes a guide where it was tried: it claims nothing and costs nothing
    const guideFromTry = () => {
        if (!state?.signedIn || tryTarget?.kind !== 'idea' || !tryAnchor || !pinned || fitAt(tryAnchor)?.tone !== 'ok') return;
        if (full) return;
        const project: GuideProject = { id: tryTarget.id, rot: tryRot, anchor: tryAnchor, palette: {}, mode: 'missing', layer: null, collapsed: false };
        // not saved: the design stays on the map
        if (!saveProjects({ items: [...projects.items, project], active: projects.items.length })) return show({ key: 'world.errors.NETWORK', tone: 'bad' });
        setHomeGuide({ ...homeGuide, hidden: true });
        cancelTry();
    };
    // an idea tried on the map stands on the surface under the pointer: the ground, or a raised platform somebody built (a home stays on the ground)
    const tryAnchorOf = (h: Hover): PlanAnchor | null => {
        const a = anchorOf(h);
        const engine = engineRef.current;
        if (!a || h?.kind !== 'block' || h.block.y < 1 || !engine || !tryPlan || tryPlan.kind !== 'idea') return a;
        const y = standLevel((level) => engine.blockAt(a.x, level, a.z)?.type, h.block.y, tryPlan.size.height);
        return y > 0 ? { ...a, y } : a;
    };
    /** the pointer over the map moves the design until it is put down */
    const follow = (h: Hover) => {
        const a = tryAnchorOf(h);
        if (a && !pinned && !starting) setTryAnchor((v) => (v && v.x === a.x && v.z === a.z && v.y === a.y ? v : a));
    };
    /** a click puts it down where it fits */
    const putDown = (h: Hover) => {
        const a = tryAnchorOf(h);
        if (a && !starting) {
            setTryAnchor(a);
            setPinned(fitAt(a)?.tone === 'ok');
        }
    };
    const [starting, setStarting] = useState(false);
    const startHere = async () => {
        if (projects.items.length >= 2 || !tryPlan || tryTarget?.kind !== 'home' || !tryAnchor || starting || !pinned || fitAt(tryAnchor)?.tone !== 'ok') return;
        const [cx, cz] = centreOf(tryPlan);
        setStarting(true);
        try {
            const h = await startWorldHome({ requestId: requestId(), recipe: draft, x: tryAnchor.x - cx, z: tryAnchor.z - cz });
            setHome(h);
            saveProjects({ ...projects, active: null });
            setHomeGuide({ mode: 'missing', hidden: false, collapsed: false, layer: null });
            cancelTry();
            show({ key: 'world.home.started', tone: 'info' });
            refreshPlots.current();
        } catch (e) {
            const d = e instanceof ApiRequestError ? (e.details as { kind?: string } | undefined) : undefined;
            const code = e instanceof ApiRequestError ? e.code : 'NETWORK';
            const key = code === 'PLOT_CONFLICT' ? `world.home.errors.${d?.kind ?? 'plot'}` : `world.home.errors.${code}`;
            show({ key: t(key, { defaultValue: '' }) ? key : 'world.errors.generic', tone: 'bad' });
        } finally {
            setStarting(false);
        }
    };
    const signInFromTry = () => {
        if (tryTarget) store.set(TRY_KEY, { target: tryTarget, at: tryAnchor, rot: tryRot, when: Date.now() });
        onNavigate('/login');
    };
    // D211, D237: no home, building or sketch goes on what the shared buildings keep
    const noGo = inShared;
    const fitAt = (anchor: PlanAnchor) => {
        const engine = engineRef.current;
        if (!engine || !tryPlan) return null;
        const world: FitWorld = {
            at: (x, y, z, decorRot) => {
                const b = engine.blockInSlot(x, y, z, decorRot);
                return b ? { type: b.type, mine: isMine(b.id) } : undefined;
            },
            decorRots: engine.decorRots,
            ground: (x, z) => isGround(engine.blockAt(x, 0, z)?.type),
            protectedPlot: (x, z) => plots.protectedPlots.current.some(([l, t, r, b]) => x >= l && x <= r && z >= t && z <= b),
            reserved: (x, z) => noGo(x, z),
            known: (x, z) => syncRef.current?.isLoaded(chunkOf(x), chunkOf(z)) ?? false,
        };
        return evaluateFit(tryPlan, anchor, world, balanceNow);
    };
    // the design tried on the map is checked against the loaded world when it moves, turns or the balance changes, and once a second
    // while shown (a block placed by somebody else may now be in the way); local reads only
    useEffect(() => {
        const engine = engineRef.current;
        if (!tryPlan || !tryAnchor || !engine) return;
        const refit = () => {
            const report = fitAt(tryAnchor);
            if (!report) return;
            if (report.tone !== 'ok') setPinned(false);
            setTryReport((prev) => (sameValue(prev, report) ? prev : report));
            engine.setPlanGhost({ blocks: report.ghost, marks: report.marks.map(m => m.tone === 'warn' ? { ...m, tone: 'bad' as const } : m), tone: report.missingLand ? 'bad' : report.tone });
        };
        refit();
        const timer = setInterval(() => document.visibilityState === 'visible' && refit(), 1000);
        return () => clearInterval(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [tryPlan, tryAnchor, balanceNow]);
    return { startTry, returnToIdeas, rotateTry, nudgeTry, guideFromTry, startHere, starting, signInFromTry, follow, putDown };
}

export function useKeptTry(engineRef: RefObject<WorldEngine | null>, state: WorldState | null, loading: Opening | null, failed: string | null, startTry: (target: TryTarget, at?: PlanAnchor, rot?: number) => void): void {
    // leaving the page or cancelling frees the temporary picture
    useEffect(() => () => engineRef.current?.setPlanGhost(null), []);
    // a design kept through signing in comes back, rechecked against the world as it is now (a day at most)
    useEffect(() => {
        if (!state || loading || failed) return;
        const kept = store.get<{ target: TryTarget; at: PlanAnchor | null; rot: number; when: number } | null>(TRY_KEY, null);
        if (!kept) return;
        store.set(TRY_KEY, null);
        if (Date.now() - kept.when < 24 * 3600_000 && kept.target && (kept.target.kind === 'home' || IDEAS.some((i) => i.id === (kept.target as { id: string }).id))) startTry(kept.target, kept.at ?? undefined, kept.rot);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [state?.signedIn, loading, failed, state === null]);
}
