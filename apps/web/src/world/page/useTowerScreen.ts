import { useEffect, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import type { WorldState } from '@typeguru/contracts';
import { TOWER, TOWER_METRICS } from '@typeguru/core';
import type { WorldEngine } from '../engine';
import { refreshTower, towerSnapshot } from '../towerFeed';
import type { Opening } from '../worldPageConfig';

/** the figures on the screens of the statistics tower */
export function useTowerScreen(engineRef: RefObject<WorldEngine | null>, state: WorldState | null, loading: Opening | null, failed: string | null): void {
    const { t } = useTranslation();
    // TG_013 stage 11: the statistics tower. The site comes from the server; the screens rotate through the figures every few seconds and are
    // redrawn only when the shown text changes. A hidden tab neither polls nor redraws; stale figures show a dash.
    useEffect(() => {
        if (!state || loading || failed) return;
        let metric = 0;
        let alive = true;
        const draw = () => {
            const engine = engineRef.current;
            const snap = towerSnapshot();
            if (!engine || !snap.data) return;
            engine.setTower(snap.data.site);
            if (!snap.data.site) return;
            const sum = snap.data.summary;
            const m = TOWER_METRICS[metric % TOWER_METRICS.length]!;
            const ok = !!sum && !snap.stale;
            engine.setTowerScreen({
                title: t(ok ? `world.tower.${m}` : 'world.tower.unavailable'),
                value: ok ? sum[m] : null,
                footer: t(m === 'charsTotal' ? 'world.tower.footerTotal' : 'world.tower.footerDay'),
            });
        };
        const poll = () => {
            if (document.hidden) return;
            void refreshTower().then(() => alive && draw());
        };
        poll();
        const fetchTimer = window.setInterval(poll, TOWER.refreshMs);
        const turnTimer = window.setInterval(() => {
            if (document.hidden) return;
            metric += 1;
            draw();
        }, 6000);
        return () => {
            alive = false;
            window.clearInterval(fetchTimer);
            window.clearInterval(turnTimer);
        };
    }, [state === null, loading, failed, t]);
}
