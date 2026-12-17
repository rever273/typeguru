import type { HomeRecipe } from '@typeguru/core';

export type ProjectRef = { kind: 'idea'; id: string } | { kind: 'home'; recipe: HomeRecipe };
export type GoalQuote = { project: ProjectRef; points: number };

// Display only. Bump when plan prices change. World recalculates before use.
export const goalKey = (tag: string) => 'tg_world_goal_v1.' + tag;
export function goalViewer({ guest, ownerTag }: { guest: boolean; ownerTag: string | null }) {
    // The first lesson creates the guest. Only carry the tab's pre-lesson choice into that guest.
    if (!guest) {
        saveGoal('visitor', null);
        return ownerTag;
    }
    if (!ownerTag) return 'visitor';
    const initial = readGoal('visitor');
    if (initial && (readGoal(ownerTag) || saveGoal(ownerTag, initial))) saveGoal('visitor', null);
    return ownerTag;
}
export function parseGoal(raw: string | null): GoalQuote | null {
    try {
        const q: GoalQuote = JSON.parse(raw ?? 'null');
        if (!Number.isSafeInteger(q?.points) || q.points <= 0) return null;
        const p = q.project;
        const id = p?.kind === 'idea' ? p.id : p?.kind === 'home' ? p.recipe?.family : null;
        return typeof id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(id) ? q : null;
    } catch { return null; }
}

const storage = (tag: string) => tag === 'visitor' ? sessionStorage : localStorage;
export function readGoal(tag: string): GoalQuote | null {
    try { return parseGoal(storage(tag).getItem(goalKey(tag))); } catch { return null; }
}

export function saveGoal(tag: string, quote: GoalQuote | null) {
    try {
        if (quote) storage(tag).setItem(goalKey(tag), JSON.stringify(quote));
        else storage(tag).removeItem(goalKey(tag));
        return true;
    } catch { return false; }
}

export function goalProgress(goal: GoalQuote, balance: number) {
    return { remaining: Math.max(0, goal.points - balance), percent: Math.min(100, 100 * balance / goal.points) };
}
