import { useMemo, useRef, useState } from 'react';
import type { WorldHomeState, WorldState } from '@typeguru/contracts';
import { planHome, plotOf, type HomeRecipe } from '@typeguru/core';
import { applyPalette, type GuideMode, type GuideProject } from '../guide';
import { centreOf, homeTry, ideaTry, type PlanAnchor, type TryPlan } from '../homeFit';
import { IDEAS } from '../ideas';
import { GUIDE_HOME_KEY, GUIDE_KEY, store } from '../worldPageConfig';

type Projects = { items: GuideProject[]; active: number | null };
export type GuideProjects = ReturnType<typeof useGuideProjects>;

/**
 * TG_013 stage 5: the buildings a person follows, two at the most with an unfinished home. An ordinary one is kept here (never a protection);
 * the home's is rebuilt from the server recipe. The guide shown is the active one of them, or the home's.
 */
export function useGuideProjects(state: WorldState | null, home: WorldHomeState | null) {
    const [accountProjects, setAccountProjects] = useState<Projects>(() => {
        const old = store.get<(GuideProject & { ctx: string }) | null>(GUIDE_KEY, null);
        const items = old?.ctx === 'acct' ? [old] : [];
        const saved = store.get<Projects>(GUIDE_KEY + '_acct', { items, active: items.length ? 0 : null });
        return { ...saved, items: saved.items.filter(g => IDEAS.some(i => i.id === g.id)) };
    });
    const projects = state?.signedIn ? accountProjects : { items: [], active: null };
    const projectsNow = useRef(projects);
    projectsNow.current = projects;
    const saveProjects = (next: Projects) => {
        if (!state?.signedIn) return;
        projectsNow.current = next;
        store.set(GUIDE_KEY + '_acct', next);
        setAccountProjects(next);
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
