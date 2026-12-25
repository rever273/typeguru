import type { RefObject } from 'react';
import type { WorldEngine } from '../engine';
import type { WorldSync } from '../sync';

/** ?worldDebug: the measurements panel (docs/internal/typeworld-performance-plan.md, Phase 0), written straight into its element; returns its timer */
export function startMeasurements(engine: WorldEngine, sync: WorldSync, panel: RefObject<HTMLElement | null>): ReturnType<typeof setInterval> {
    let frames = engine.frames;
    let at = performance.now();
    return setInterval(() => {
        const el = panel.current;
        if (!el) return;
        const now = performance.now();
        const fps = ((engine.frames - frames) * 1000) / (now - at);
        frames = engine.frames;
        at = now;
        const info = engine.renderer.info;
        const calls = (path: string) => {
            const list = performance.getEntriesByType('resource').filter((e) => e.name.includes(path)) as PerformanceResourceTiming[];
            const e = list[list.length - 1];
            if (!e) return '-';
            const server = e.serverTiming?.map((s) => `${s.name} ${Math.round(s.duration)}${s.description ? ` (${s.description})` : ''}`).join(', ');
            return `${Math.round(e.duration)} ms${server ? ` [${server}]` : ''} x${list.length}`;
        };
        el.textContent = [
            `fps ${fps.toFixed(0)} (frames drawn only while something changes)`,
            `draw calls ${info.render.calls}, triangles ${info.render.triangles}, meshes ${engine.meshCount}`,
            `blocks ${engine.blockCount}, drawn ${engine.drawnCount}, last rebuild ${engine.lastRebuildMs.toFixed(1)} ms`,
            `pixel ratio ${engine.renderer.getPixelRatio()}, shadows ${engine.renderer.shadowMap.enabled ? 'on' : 'off'}`,
            `gpu ${engine.gpu || '?'}${engine.softwareRendering ? ' (SOFTWARE)' : ''}`,
            `chunks ${sync.loadedChunks}, chunk requests ${sync.requests}`,
            `last tile keys ${calls('/world/tiles')}`,
            `last tile ${calls('/world/tile/')}`,
            `last build ${calls('/world/build')}`,
            `last poll ${calls('/world/changes')}`,
        ].join('\n');
    }, 500);
}
