import { useEffect, useRef, useState } from 'react';
import type { WorldHomeState } from '@typeguru/contracts';
import { upgradeRecipe, type HomeRecipe } from '@typeguru/core';
import type { GoalControl } from '../goals/GoalButton';
import { IDEAS, type IdeaTab } from '../ideas';
import { sameValue, type Opening } from '../worldPageConfig';

/** the project a person saved as a goal: a link to it (?goal=1) opens it in the Ideas window, and a finished home ends its goal */
export function useSavedGoal({ projectGoal, loading, home, setDraftState, setIdeasTab, setIdeasOpen }: {
    projectGoal: GoalControl;
    loading: Opening | null;
    home: WorldHomeState | null;
    setDraftState: (r: HomeRecipe) => void;
    setIdeasTab: (tab: IdeaTab) => void;
    setIdeasOpen: (open: boolean) => void;
}): void {
    const [requestedGoal] = useState(() => new URLSearchParams(location.search).get('goal') === '1');
    const openGoal = useRef(requestedGoal);
    useEffect(() => {
        if (!openGoal.current || loading || !projectGoal.ready) return;
        openGoal.current = false;
        const project = projectGoal.goal?.project;
        if (!project) return;
        if (project.kind === 'home') {
            setDraftState(upgradeRecipe(project.recipe));
            setIdeasTab('home');
        } else setIdeasTab(IDEAS.find(i => i.id === project.id)?.effort ?? 'simple');
        setIdeasOpen(true);
    }, [loading, projectGoal.ready, projectGoal.goal]);
    const savedProject = projectGoal.goal?.project;
    useEffect(() => {
        if (home?.status !== 'completed' || savedProject?.kind !== 'home' || !home.recipe) return;
        const recipe = home.recipe;
        // a goal saved before recipe v3 matches the completed home on every field but the version and the floor
        const stale = savedProject.recipe.v < 3;
        if (Object.entries(savedProject.recipe).every(([k,v]) => (stale && (k === 'v' || k === 'floor')) || sameValue(v, recipe[k as keyof typeof recipe]))) projectGoal.set(null);
    }, [home, savedProject]);
}
