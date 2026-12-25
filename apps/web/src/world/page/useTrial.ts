import { useMemo, useRef, useState } from 'react';
import { defaultRecipe, randomRecipe, recipeProblem, seededRandom, upgradeRecipe, type HomeRecipe } from '@typeguru/core';
import { OFFER_HOME } from '../../components/worldInvites';
import { homeTry, ideaTry, type FitReport, type PlanAnchor, type TryPlan } from '../homeFit';
import { IDEAS } from '../ideas';
import { DRAFT_KEY, seedOf, store, type TryTarget } from '../worldPageConfig';

export type Trial = ReturnType<typeof useTrial>;

/** the home being designed, and the design being tried on the map: which one, where, how it is turned and whether it fits (useTryOnMap.ts) */
export function useTrial(offer: boolean) {
    // TG_013 stage 2: the design in the My Home tab, kept across closing the panel and reloads
    const [draft, setDraftState] = useState<HomeRecipe>(() => {
        if (offer) return defaultRecipe(OFFER_HOME);
        const saved = store.get<HomeRecipe | null>(DRAFT_KEY, null);
        try {
            if (saved && recipeProblem(saved) === null) return upgradeRecipe(saved);
        } catch {
            /* a stale or damaged draft: start again */
        }
        return randomRecipe('cottage', seededRandom(seedOf()));
    });
    const setDraft = (r: HomeRecipe) => {
        store.set(DRAFT_KEY, r);
        setDraftState(r);
    };
    // TG_013 stage 3: a design tried on the map: local only, never a write
    const [tryTarget, setTryTarget] = useState<TryTarget | null>(null);
    const [tryRot, setTryRot] = useState(0);
    const [tryAnchor, setTryAnchor] = useState<PlanAnchor | null>(null);
    const [tryReport, setTryReport] = useState<FitReport | null>(null);
    const [pinned, setPinned] = useState(false);
    const tryingRef = useRef(false);
    tryingRef.current = tryTarget !== null;
    const tryPlan = useMemo<TryPlan | null>(() => {
        if (!tryTarget) return null;
        if (tryTarget.kind === 'home') return homeTry(draft);
        const idea = IDEAS.find((i) => i.id === tryTarget.id);
        return idea ? ideaTry(idea, tryRot) : null;
    }, [tryTarget, draft, tryRot]);
    return { draft, setDraft, setDraftState, tryTarget, setTryTarget, tryRot, setTryRot, tryAnchor, setTryAnchor, tryReport, setTryReport, pinned, setPinned, tryingRef, tryPlan };
}
