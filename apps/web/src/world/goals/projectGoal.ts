import { useEffect, useState } from 'react';
import { blockType, planHome, recipeProblem, upgradeRecipe } from '@typeguru/core';
import { fetchMe } from '../../api';
import { goalKey, goalViewer, readGoal, saveGoal, type ProjectRef, type GoalQuote } from '../../components/worldGoal';
import { IDEAS, ideaCost } from '../ideas';

export function quoteProject(project: ProjectRef): GoalQuote | null {
    try {
        if (project.kind === 'idea') {
            const idea = IDEAS.find(i => i.id === project.id);
            if (!idea || idea.blocks.some(b => blockType(b.type)?.letters)) return null;
            return { project, points: ideaCost(idea).points };
        }
        if (recipeProblem(project.recipe)) return null;
        // an old goal is quoted at today's price: the design it opens is upgraded to the current recipe
        const plan = planHome(upgradeRecipe(project.recipe));
        if (plan.elements.some(b => b.required && blockType(b.type)?.letters)) return null;
        return { project, points: plan.cost.total };
    } catch { return null; }
}

const ASK_AGAIN_MS = 15_000;
const ASK_AGAIN_MAX_MS = 120_000;

// Share the existing World identity read between the daily checklist and saved projects.
/** `lessons`: finished over the world; the first one makes a visitor a guest with a tag of their own */
export function useWorldViewer(signedIn?: boolean, lessons = 0) {
    const [viewer, setViewer] = useState<string | null>();
    useEffect(() => {
        if (signedIn === undefined) return;
        let live = true;
        // an answer that did not come is asked for again: after a pause that grows, and when the person comes back to the window
        let failed = false;
        let askedAt = 0;
        let pause = ASK_AGAIN_MS;
        let latest = 0;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const ask = () => {
            clearTimeout(timer);
            failed = false;
            askedAt = Date.now();
            const mine = ++latest;
            void fetchMe().then(me => {
                if (!live || mine !== latest) return;
                pause = ASK_AGAIN_MS;
                setViewer(goalViewer(me));
            }, () => {
                if (!live || mine !== latest) return;
                failed = true;
                setViewer(null);
                // a hidden page waits for the focus
                timer = setTimeout(() => { if (!document.hidden) ask(); }, pause);
                pause = Math.min(pause * 2, ASK_AGAIN_MAX_MS);
            });
        };
        const load = () => {
            setViewer(undefined);
            ask();
        };
        const back = () => { if (failed && Date.now() - askedAt >= 5_000) ask(); };
        load();
        window.addEventListener('tg:auth', load);
        window.addEventListener('focus', back);
        return () => { live = false; clearTimeout(timer); window.removeEventListener('tg:auth', load); window.removeEventListener('focus', back); };
    }, [signedIn]);
    useEffect(() => {
        if (!lessons || viewer !== 'visitor') return;
        let live = true;
        void fetchMe().then(me => { if (live) setViewer(goalViewer(me)); }, () => {});
        return () => { live = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [lessons]);
    return viewer;
}

export function useProjectGoal(viewer?: string | null) {
    const [stored, setStored] = useState<{ tag: string; goal: GoalQuote | null }>();
    const [failed, setFailed] = useState(false);
    useEffect(() => {
        if (!viewer) return;
        const load = () => {
            const saved = readGoal(viewer);
            const goal = saved && quoteProject(saved.project);
            if (saved && saved.points !== goal?.points) saveGoal(viewer, goal);
            setStored({ tag: viewer, goal });
        };
        const sync = (e: StorageEvent) => { if (e.key === goalKey(viewer)) load(); };
        load();
        window.addEventListener('storage', sync);
        return () => window.removeEventListener('storage', sync);
    }, [viewer]);
    const goal = stored && stored.tag === viewer ? stored.goal : null;
    const set = (next: GoalQuote | null) => {
        if (!viewer) return;
        const ok = saveGoal(viewer, next);
        setFailed(!ok);
        if (ok) setStored({ tag: viewer, goal: next });
    };
    return { goal, set, failed, ready: !!viewer && stored?.tag === viewer };
}
