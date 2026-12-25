import { useEffect, useRef, useState, type RefObject } from 'react';
import type { WorldState } from '@typeguru/contracts';
import type { TreeSpecies } from '@typeguru/core';
import { fetchWorldHomes } from '../../api';
import type { WorldEngine } from '../engine';
import type { useOwnLetters } from './useOwnLetters';
import { sameValue, type Opening } from '../worldPageConfig';

export type WorldPlots = ReturnType<typeof useWorldPlots>;

/** the homes in view: their protected plots, outlines, trees, plaques, letters and residents, read together from the server */
export function useWorldPlots({ engineRef, state, homeKeyRef, letters: { plotLetters, pushDrops } }: {
    engineRef: RefObject<WorldEngine | null>;
    state: WorldState | null;
    homeKeyRef: RefObject<string | undefined>;
    letters: Pick<ReturnType<typeof useOwnLetters>, 'plotLetters' | 'pushDrops'>;
}) {
    const protectedPlots = useRef<Array<[number, number, number, number]>>([]);
    const [plotPlaques, setPlotPlaques] = useState<Array<{ key: string; x: number; y: number; z: number; rot: number; style: 'starter' | 'keyboard' | 'speed' | 'accuracy' }>>([]);
    // TG_013 stage 6: planted trees in view
    const [plotTrees, setPlotTrees] = useState<Array<{ species: TreeSpecies; stage: number; x: number; z: number }>>([]);
    const refreshPlots = useRef<(force?: boolean) => void>(() => {});
    const plotRequest = useRef<{ engine: WorldEngine; area: string } | null>(null);
    refreshPlots.current = (force = true) => {
        const engine = engineRef.current;
        if (!engine || !state) return;
        const keys = engine.visibleChunks().slice(0, 64);
        if (!keys.length) return;
        const area = keys.map(([cx, cz]) => `${cx}:${cz}`).sort().join(',');
        if (!force && plotRequest.current?.engine === engine && plotRequest.current.area === area) return;
        const request = { engine, area };
        plotRequest.current = request;
        fetchWorldHomes(keys)
            .then((r) => {
                if (plotRequest.current !== request || engineRef.current !== engine) return;
                const homeKey = homeKeyRef.current;
                protectedPlots.current = r.plots.filter(p => p.key !== homeKey).map(p => p.plot);
                engine.setPlotOutlines(r.plots
                    .filter((p) => p.status === 'building' && (p.key === homeKey || !p.hideOutline))
                    .map((p) => ({ x0: p.plot[0], z0: p.plot[1], x1: p.plot[2], z1: p.plot[3], own: p.key === homeKey })));
                const trees = r.plots.flatMap((p) => (p.tree ? [p.tree] : []));
                setPlotTrees((prev) => (sameValue(prev, trees) ? prev : trees));
                const plaques = r.plots.flatMap((p) => (p.plaque ? [{ key: p.key, ...p.plaque }] : []));
                plotLetters.current = r.plots.filter((p) => p.letters?.length).map((p) => ({ key: p.key, plot: p.plot, tree: p.tree, letters: p.letters! }));
                pushDrops.current();
                engine.setHomeLife(r.plots.map((p) => ({ key: p.key, plot: p.plot, status: p.status, residents: p.residents, practisedAgo: p.practisedAgo, plaque: p.plaque, mailbox: p.mailbox })));
                setPlotPlaques((prev) => (sameValue(prev, plaques) ? prev : plaques));
            })
            .catch(() => {
                if (plotRequest.current === request) plotRequest.current = null;
            });
    };
    return { protectedPlots, plotPlaques, plotTrees, refreshPlots };
}

/** the plots in view: read when the world is ready, after a start and once a minute while the tab is visible */
export function usePlotRefresh(refreshPlots: RefObject<(force?: boolean) => void>, state: WorldState | null, loading: Opening | null, failed: string | null, homeKey: string | undefined): void {
    useEffect(() => {
        if (!state || loading || failed) return;
        refreshPlots.current();
        const timer = setInterval(() => document.visibilityState === 'visible' && refreshPlots.current(), 60_000);
        return () => clearInterval(timer);
    }, [state === null, loading, failed, homeKey]);
}
