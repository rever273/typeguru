import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { chunkOf } from '@typeguru/core';
import type { WorldHomeState } from '@typeguru/contracts';
import type { WorldEngine } from '../engine';
import type { WorldSync } from '../sync';
import { groupTypes } from './blockGroups';
import { assignHomeTheme, readSelection, themeNames, type Selection, type Suggestion, type Theme } from './homeThemes';
import { HOME_TARGET, chooseHomeTasks, summarisePlot, type PlotSummary } from './homeSuggestions';

export function suggestionKey(id: Suggestion) {
    const ids = groupTypes(id);
    return ids.length === 1 ? 'worldBlocks.' + ids[0] : 'world.yard.' + id;
}

export function HomeSuggestions({ identity, plot, find, preview = false }: {
    identity: string; plot: PlotSummary | null; find: (id: Suggestion) => void; preview?: boolean;
}) {
    const { t } = useTranslation();
    const key = 'tg_yard_v1.' + identity;
    const [selection, setSelection] = useState<Selection>(() => {
        if (!preview) {
            try {
                const saved = readSelection(localStorage.getItem(key));
                if (saved) return saved;
            } catch { /* browser storage is optional */ }
        }
        return { theme: assignHomeTheme(identity), items: [] };
    });
    const { theme } = selection;
    const items = useMemo(() => plot ? chooseHomeTasks(identity,theme,plot,selection.items) : [],
        [identity, theme, plot, selection.items]);
    useEffect(() => {
        if (preview || (!items.length && selection.items.length)) return;
        const value = { theme, items };
        if (items.join() !== selection.items.join()) {
            setSelection(value);
            return;
        }
        try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* keep the current selection */ }
    }, [key, preview, items, theme, selection]);
    const completed = plot?.done.size ?? 0;
    if (completed >= HOME_TARGET) return null;
    return <details className="home-suggestions" data-testid="home-suggestions" open>
        <summary>{t('world.yard.title')} {plot && <span>{completed}/{HOME_TARGET}</span>}</summary>
        <select value={theme} aria-label={t('world.yard.theme')}
            onChange={e => setSelection({theme: e.target.value as Theme, items: []})}>
            {themeNames.map(id => <option value={id} key={id}>{t('world.yard.themes.' + id)}</option>)}
        </select>
        {!plot ? <small>{t('world.yard.pending')}</small> : !items.length ? <small>{t('world.yard.full')}</small> :
            items.map(id => {
                const name = t(suggestionKey(id));
                const swap = chooseHomeTasks(identity,theme,plot,items,id).find(k => !items.includes(k) && !plot.done.has(k));
                return <div className="yard-row" key={id} data-suggestion={id}>
                    <button type="button" className="yard-find" title={t('world.daily.find')} onClick={() => find(id)}>
                        <i className="pi pi-search" aria-hidden="true" /> {name}
                    </button>
                    {swap && <button type="button" className="yard-swap" title={t('world.yard.swap')}
                        aria-label={t('world.yard.swap') + ' ? ' + name}
                        onClick={() => setSelection({theme, items: items.map(k => k === id ? swap : k)})}>
                        <i className="pi pi-refresh" aria-hidden="true" />
                    </button>}
                </div>;
            })}
    </details>;
}

/** Stay subscribed when the panel closes for placement. Retire the observer at the shared target. */
export function useHomeProgress(home: WorldHomeState | null, viewer: string | null | undefined,
    engine: WorldEngine | null, sync: WorldSync | null) {
    const [plot, setPlot] = useState<PlotSummary | null | 'done'>(null);
    const identity = home?.key && viewer ? viewer + '.' + home.key : null;
    useEffect(() => {
        setPlot(null);
        if (!identity || !engine || !sync || home?.status !== 'completed' || !home.plot || home.expired) return;
        const bounds = home.plot;
        const key = 'tg_yard_done.' + identity;
        try {
            if (localStorage.getItem(key)) {
                setPlot('done');
                return;
            }
        } catch { /* rely on the actual plot */ }
        let scheduled = 0;
        let sawIncomplete = false;
        const refresh = () => {
            scheduled = 0;
            const next = summarisePlot({ ...home, plot: bounds }, (x,z) => sync.isLoaded(x,z), (x,z) => engine.blocksInChunk(x,z));
            setPlot(next);
            if (!next) return;
            if (next.done.size < HOME_TARGET) { sawIncomplete = true; return; }
            engine.onPlotChange = undefined;
            try { localStorage.setItem(key,'1'); } catch { /* no financial or server consequences */ }
            if (sawIncomplete && !document.hidden) {
                const [x0,z0,x1,z1] = home.core ?? bounds;
                engine.playDailyCelebration({ x:(x0+x1)/2, y:4 + 3 * (home.recipe?.floors ?? 1), z:(z0+z1)/2 });
            }
        };
        const [left,top,right,bottom] = bounds.map(chunkOf) as [number,number,number,number];
        engine.onPlotChange = (cx,cz) => {
            if (!scheduled && cx >= left && cx <= right && cz >= top && cz <= bottom)
                scheduled = requestAnimationFrame(refresh);
        };
        refresh();
        return () => {
            engine.onPlotChange = undefined;
            cancelAnimationFrame(scheduled);
        };
    }, [engine, sync, home, identity]);
    return { identity, plot };
}
