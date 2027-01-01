import { useEffect, useMemo, useRef, useState } from 'react';
import type { WorldHomeState, WorldState } from '@typeguru/contracts';
import { planHome, plotOf, type HomeRecipe } from '@typeguru/core';
import { applyPalette, type GuideMode, type GuideProject } from '../guide';
import { centreOf, homeTry, ideaTry, type PlanAnchor, type TryPlan } from '../homeFit';
import { IDEAS } from '../ideas';
import { GUIDE_HOME_KEY, GUIDE_KEY, store } from '../worldPageConfig';

type Projects = { items: GuideProject[]; active: number | null };
export type GuideProjects = ReturnType<typeof useGuideProjects>;

const NONE: Projects = { items: [], active: null };

/**
 * The list kept for one account (`viewer`: its opaque tag), so another account of the same browser neither sees nor removes it. A list kept
 * before that, for whoever was signed in, goes to the first account that reads it.
 */
export function readProjects(viewer: string): Projects {
    const key = GUIDE_KEY + '_acct.' + viewer;
    let saved = store.get<Projects | null>(key, null);
    if (!saved) {
        const old = store.get<(GuideProject & { ctx: string }) | null>(GUIDE_KEY, null);
        const items = old?.ctx === 'acct' ? [old] : [];
        const shared = store.get<Projects | null>(GUIDE_KEY + '_acct', null);
        saved = shared ?? { items, active: items.length ? 0 : null };
        if (shared || items.length) {
            store.set(key, saved);
            store.remove(GUIDE_KEY + '_acct');
            store.remove(GUIDE_KEY);
        }
    }
    return { ...saved, items: saved.items.filter(g => IDEAS.some(i => i.id === g.id)) };
}

/**
 * TG_013 stage 5: the buildings a person follows, two at the most with an unfinished home. An ordinary one is kept here (never a protection);
 * the home's is rebuilt from the server recipe. The guide shown is the active one of them, or the home's.
 */
export function useGuideProjects(state: WorldState | null, home: WorldHomeState | null, viewer: string | null | undefined) {
    const account = state?.signedIn && viewer ? viewer : null;
    const [loaded, setLoaded] = useState<{ account: string | null; projects: Projects }>({ account: null, projects: NONE });
    useEffect(() => setLoaded({ account, projects: account ? readProjects(account) : NONE }), [account]);
    const projects = account && loaded.account === account ? loaded.projects : NONE;
    const projectsNow = useRef(projects);
    projectsNow.current = projects;
    /** false: not saved, the account is not known (yet) */
    const saveProjects = (next: Projects): boolean => {
        if (!account) return false;
        projectsNow.current = next;
        store.set(GUIDE_KEY + '_acct.' + account, next);
        setLoaded({ account, projects: next });
        return true;
    };
    const unfinishedHome = !!home && !home.expired && (home.status === 'pending' || home.status === 'building');
    const full = projects.items.length + Number(unfinishedHome) >= 2;
    const setGuide = (g: GuideProject) => {
        saveProjects({ ...projects, items: projects.items.map((item, i) => i === projects.active ? g : item) });
    };
    const removeProject = (index: number) => {
        const active = projects.active;
        saveProjects({
            items: projects.items.filter((_, i) => i !== index),
            active: active === null || active === index ? null : active > index ? active - 1 : active,
        });
    };
    const [homeGuide, setHomeGuideState] = useState(() => store.get<{ mode: GuideMode; layer: number | null; collapsed: boolean; hidden: boolean }>(GUIDE_HOME_KEY, { mode: 'missing', layer: null, collapsed: false, hidden: false }));
    const setHomeGuide = (g: typeof homeGuide) => {
        store.set(GUIDE_HOME_KEY, g);
        setHomeGuideState(g);
    };
    const projectBuild = useRef<{ project: GuideProject; id: number } | null>(null);
    const restoreProject = useRef<(id: number) => void>(() => {});
    const ordinaryGuide = projects.active === null ? null : projects.items[projects.active] ?? null;
    const guidedHome = home && (home.status === 'pending' || home.status === 'building') && home.recipe && !home.expired && !ordinaryGuide && !homeGuide.hidden ? home : null;
    // the plan as the idea draws it (no palette): the materials panel lists its materials, so a swapped one can be swapped again or back
    const guideBasePlan = useMemo<TryPlan | null>(() => {
        const idea = ordinaryGuide ? IDEAS.find((i) => i.id === ordinaryGuide.id) : undefined;
        return idea ? ideaTry(idea, ordinaryGuide!.rot) : null;
    }, [ordinaryGuide?.id, ordinaryGuide?.rot]);
    const guidePlan = useMemo<TryPlan | null>(() => {
        if (ordinaryGuide) {
            const idea = IDEAS.find((i) => i.id === ordinaryGuide.id);
            return idea ? applyPalette(ideaTry(idea, ordinaryGuide.rot), ordinaryGuide.palette) : null;
        }
        if (guidedHome?.recipe) {
            try {
                return homeTry(guidedHome.recipe as HomeRecipe);
            } catch {
                return null; // a recipe of a retired version: the plot still stands, no guide
            }
        }
        return null;
    }, [ordinaryGuide, guidedHome?.recipe]);
    const guideAnchor = useMemo<PlanAnchor | null>(() => {
        if (ordinaryGuide) return ordinaryGuide.anchor;
        if (!guidedHome?.recipe || !guidePlan || !guidedHome.core) return null;
        // the plan's origin is where its core starts: the server keeps the core, the recipe gives the offset
        const core0 = plotOf(planHome(guidedHome.recipe as HomeRecipe), 0, 0).core;
        const [cx, cz] = centreOf(guidePlan);
        return { x: guidedHome.core[0] - core0[0] + cx, z: guidedHome.core[1] - core0[1] + cz };
    }, [ordinaryGuide, guidedHome, guidePlan]);
    const guideSettings = ordinaryGuide ?? homeGuide;
    const setGuideSettings = (patch: Partial<{ mode: GuideMode; layer: number | null; collapsed: boolean }>) => {
        if (ordinaryGuide) setGuide({ ...ordinaryGuide, ...patch });
        else setHomeGuide({ ...homeGuide, ...patch });
    };
    return { projects, projectsNow, saveProjects, removeProject, unfinishedHome, full, setGuide, homeGuide, setHomeGuide, projectBuild, restoreProject, ordinaryGuide, guidedHome, guideBasePlan, guidePlan, guideAnchor, guideSettings, setGuideSettings };
}
