import { useEffect, useRef, useState, type RefObject } from 'react';
import { blockType, chunkOf, TREE_CLEAR_HEIGHT, WORLD } from '@typeguru/core';
import { worldBuildCelebration } from '../../api';
import { inShared } from '../communityView';
import type { WorldEngine } from '../engine';
import type { GoalControl } from '../goals/GoalButton';
import { applyPalette, guideView, type GuideProject, type GuideView } from '../guide';
import { centreOf, ideaTry, liftOf, type FitWorld } from '../homeFit';
import { IDEAS } from '../ideas';
import { useNextChoice } from '../nextBlocks';
import { isPendingId, type WorldSync } from '../sync';
import type { GuideProjects } from './useGuideProjects';
import type { PlantSpot } from '../WorldPlantPicker';
import { GUIDE_BACK_KEY, sameValue, store, type Notice } from '../worldPageConfig';

/** the celebration over a finished building: the server's event when it answers, else only this page's own */
function celebrate(engine: WorldEngine, blockId: number, spot: { x: number; y: number; z: number }): void {
    const fallback = { id: `local:${blockId}`, ...spot };
    void worldBuildCelebration({ actionId: blockId, ...spot })
        .then(({ event }) => { if (engine.blockById(blockId)) engine.playBuildCelebration(event ?? fallback); })
        .catch(() => { if (engine.blockById(blockId)) engine.playBuildCelebration(fallback); });
}

/**
 * TG_013 stage 5: the guide reads the loaded world around its plan (local reads only, never a server call) when the balance changes, the
 * person edits the guide, and once a second while shown; a block of anybody's, an undo or a rollback is simply what is standing now
 */
export function useGuideReading({ engineRef, syncRef, guides, signedIn, balanceNow, trying, tryingRef, ideasOpen, inFlight, isMine, projectGoal, setPlantSpots, pick, show, onPractice }: {
    engineRef: RefObject<WorldEngine | null>;
    syncRef: RefObject<WorldSync | null>;
    guides: GuideProjects;
    signedIn: boolean | undefined;
    balanceNow: number;
    /** a design is being tried on the map: the guide rests */
    trying: boolean;
    tryingRef: RefObject<boolean>;
    ideasOpen: boolean;
    inFlight: RefObject<Set<string>>;
    isMine: (id: number) => boolean;
    projectGoal: GoalControl;
    setPlantSpots: (update: (prev: PlantSpot[]) => PlantSpot[]) => void;
    /** takes the block the plan asks for */
    pick: (type: string, rot: number) => void;
    show: (n: Notice | null) => void;
    onPractice: () => void;
}) {
    const { projects, projectsNow, saveProjects, unfinishedHome, restoreProject, projectBuild, ordinaryGuide, guidedHome, guidePlan, guideAnchor, guideSettings } = guides;
    const savedProject = projectGoal.goal?.project;
    const completedProjects = useRef(new Map<number, { project: GuideProject; expires: number }>());
    const [guideSeen, setGuideSeen] = useState<GuideView | null>(null);
    const guideChoice = useNextChoice(guideSeen?.choices ?? []);
    const [milestone, setMilestone] = useState(false);
    const guideMode = guideSettings.mode;
    const guideLayer = guideSettings.layer;
    const guideActive = guidePlan !== null && guideAnchor !== null && !trying;
    const guideWorld = (engine: WorldEngine): FitWorld => ({
        at: (x, y, z, decorRot) => {
            const b = engine.blockInSlot(x, y, z, decorRot);
            // an own build still waiting for the server's answer counts as placed: it is this person's (a refused one simply disappears),
            // and the guide never finishes while a change is in flight
            return b ? { type: b.type, mine: isPendingId(b.id) || isMine(b.id) } : undefined;
        },
        decorRots: engine.decorRots,
        ground: (x, z) => Boolean(blockType(engine.blockAt(x, 0, z)?.type ?? '')?.terrain),
        reserved: inShared,
        known: (x, z) => syncRef.current?.isLoaded(chunkOf(x), chunkOf(z)) ?? false,
    });
    useEffect(() => {
        if (!ideasOpen || !signedIn || !projects.items.length) return;
        const reconcile = () => {
            const engine = engineRef.current;
            const book = projectsNow.current;
            if (!engine || inFlight.current.size) return;
            const world = guideWorld(engine);
            const active = book.active === null ? null : book.items[book.active];
            const items = book.items.filter((project, index) => {
                // The active guide handles its own completion, including its notice and celebration.
                if (index === book.active && guideActive) return true;
                const idea = IDEAS.find(candidate => candidate.id === project.id);
                if (!idea) return true;
                const plan = applyPalette(ideaTry(idea, project.rot), project.palette);
                return guideView(plan, project.anchor, world, 0, 'hidden', null).next.kind !== 'done';
            });
            if (items.length === book.items.length) return;
            const index = active ? items.indexOf(active) : -1;
            saveProjects({ items, active: index < 0 ? null : index });
        };
        reconcile();
        const timer = setInterval(reconcile, 1000);
        return () => clearInterval(timer);
        // Reconcile the current saved projects against live map data without opening their guides.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [ideasOpen, signedIn, projects.items, guideActive]);
    restoreProject.current = (id) => {
        const finished = completedProjects.current.get(id);
        completedProjects.current.delete(id);
        if (!finished || finished.expires < Date.now()) return;
        const book = projectsNow.current;
        if (!signedIn || book.items.length + Number(unfinishedHome) >= 2) return;
        saveProjects({ items: [...book.items, finished.project], active: book.active ?? (guidedHome ? null : book.items.length) });
        show(null);
    };
    useEffect(() => {
        const engine = engineRef.current;
        if (!engine) return;
        if (!guideActive || !guidePlan || !guideAnchor) {
            if (!tryingRef.current) engine.setPlanGhost(null);
            engine.setWrongBlocks([]);
            setGuideSeen(null);
            return;
        }
        let previousBlocked: GuideView['next'] | null = null;
        let finished = false;
        const read = () => {
            if (finished) return;
            const world = guideWorld(engine);
            const view = guideView(guidePlan, guideAnchor, world, balanceNow, guideMode, guideLayer);
            const next = view.next;
            if (next.kind === 'done' && ordinaryGuide && projects.active !== null && !inFlight.current.size) {
                finished = true;
                const last = projectBuild.current;
                projectBuild.current = null;
                engine.setPlanGhost(null);
                setGuideSeen(null);
                setMilestone(false);
                const current = projectsNow.current;
                saveProjects({ items: current.items.filter(item => item !== ordinaryGuide), active: null });
                show({ key: 'world.guide.finished', tone: 'info' });
                if (last && last.project.id === ordinaryGuide.id && last.project.rot === ordinaryGuide.rot
                    && sameValue(last.project.anchor, ordinaryGuide.anchor) && engine.blockById(last.id)) {
                    if (savedProject?.kind === 'idea' && savedProject.id === ordinaryGuide.id) projectGoal.set(null);
                    const now = Date.now();
                    for (const [id, entry] of completedProjects.current) if (entry.expires < now) completedProjects.current.delete(id);
                    completedProjects.current.set(last.id, { project: ordinaryGuide, expires: now + WORLD.freeRemovalMs + WORLD.freeRemovalGraceMs });
                    const spot = { x: guideAnchor.x, y: Math.min(63, liftOf(guidePlan, guideAnchor) + guidePlan.size.height + 3), z: guideAnchor.z };
                    celebrate(engine, last.id, spot);
                }
                return;
            }
            const display = (next.kind === 'done' && !!ordinaryGuide) || (next.kind === 'blocked' && !sameValue(previousBlocked, next))
                ? { ...view, next: { kind: 'loading' as const, x: guideAnchor.x, z: guideAnchor.z } }
                : view;
            previousBlocked = next.kind === 'blocked' ? next : null;
            setGuideSeen((prev) => (sameValue(prev, display) ? prev : display));
            // one layer may be shown alone: the tile under its furniture is then found in the whole plan
            const planned = new Map(view.report.ghost.map((b) => [`${b.x},${b.y},${b.z}`, b.type]));
            engine.setPlanGhost({ blocks: view.ghost, marks: [], tone: 'ok', wants: (x, y, z) => planned.get(`${x},${y},${z}`) });
            engine.setWrongBlocks(view.report.wrong);
            // the yard cells a tree could stand in: ground, nothing in the reserved column (read from the loaded chunks)
            if (!ordinaryGuide && guidePlan.treeCells.length) {
                const [pcx, pcz] = centreOf(guidePlan);
                const spots = guidePlan.treeCells
                    .map(([x, z]) => ({ x: x + guideAnchor.x - pcx, z: z + guideAnchor.z - pcz }))
                    .filter((p) => world.known(p.x, p.z) && world.ground(p.x, p.z) && !world.reserved(p.x, p.z) && !Array.from({ length: TREE_CLEAR_HEIGHT }, (_, i) => world.at(p.x, i + 1, p.z)).some(Boolean));
                setPlantSpots((prev) => (sameValue(prev, spots) ? prev : spots));
            }
        };
        read();
        const timer = setInterval(() => document.visibilityState === 'visible' && read(), 1000);
        return () => {
            clearInterval(timer);
            engine.setWrongBlocks([]);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [guideActive, guidePlan, guideAnchor, balanceNow, guideMode, guideLayer, ideasOpen]);
    // after practising (here or on its own page): one dismissible note when the whole remaining cost has become affordable since then
    useEffect(() => {
        if (!guideSeen) return;
        const back = store.get<{ balance: number; remaining: number } | null>(GUIDE_BACK_KEY, null);
        if (!back) return;
        const short = back.balance < back.remaining;
        if (short && balanceNow < guideSeen.report.cost.total) return; // one more lesson may be enough
        store.set(GUIDE_BACK_KEY, null);
        if (short && guideSeen.report.cost.total > 0) setMilestone(true);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [guideSeen !== null, balanceNow]);
    const practiseFromGuide = () => {
        if (guideSeen) store.set(GUIDE_BACK_KEY, { balance: balanceNow, remaining: guideSeen.report.cost.total });
        onPractice();
    };
    /** the first placed block the plan does not accept: the camera goes there and the red frame flashes */
    const showWrong = () => {
        const w = guideSeen?.report.wrong[0];
        if (!w) return;
        const engine = engineRef.current;
        engine?.setView({ x: w.x, z: w.z });
        engine?.flash({ x: w.x, y: w.y, z: w.z });
    };
    const guideNext = guideSeen?.next.kind === 'block' ? (guideChoice.chosen ?? guideSeen.next) : guideSeen?.next;
    const showNext = () => {
        const nx = guideNext;
        if (!nx || !('x' in nx)) return;
        const engine = engineRef.current;
        engine?.setView({ x: nx.x, z: nx.z });
        if (nx.kind === 'loading') return;
        engine?.flash({ x: nx.x, y: nx.kind === 'land' ? 0 : nx.y, z: nx.z });
        if (nx.kind === 'block') {
            pick(nx.type, nx.rot);
        }
    };
    return { guideActive, guideSeen, guideChoice, guideNext, milestone, setMilestone, practiseFromGuide, showWrong, showNext };
}
