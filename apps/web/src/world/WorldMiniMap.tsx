import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { WORLD } from '@typeguru/core';
import { fetchWorldState } from '../api';
import type { WorldEngine } from './engine';

/** the map's drawing size in CSS pixels */
const W = 260;
const H = 180;
/** chunks of sea kept around the land and the view */
const MARGIN = 3;
/** the land is read again while the map is open */
const REFRESH_MS = 60_000;

interface Land {
    chunks: Array<[number, number, number]>;
    home?: [number, number];
}

/**
 * D153: a small map of the whole world at the top of the view, shown and hidden with its button. Every chunk that has land is drawn
 * (brighter where more of it is land), with the part of the world in view as a frame and the person's newest block as a dot; a click
 * moves the view there. North is up (the view itself can be turned): x grows to the right, z downwards.
 */
export function WorldMiniMap({ engine, subscribe, onClose, homeAt }: { engine: WorldEngine; subscribe: (draw: (() => void) | null) => void; onClose: () => void; homeAt?: [number, number] | null }) {
    const { t } = useTranslation();
    const canvas = useRef<HTMLCanvasElement | null>(null);
    const land = useRef<Land>({ chunks: [] });
    const frame = useRef<{ x0: number; z0: number; cell: number } | null>(null);
    const [error, setError] = useState(false);
    const homeRef = useRef<[number, number] | null>(null);
    homeRef.current = homeAt ?? null;

    const draw = useCallback(() => {
        const el = canvas.current;
        const g = el?.getContext('2d');
        if (!el || !g) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        if (el.width !== W * dpr) {
            el.width = W * dpr;
            el.height = H * dpr;
        }
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        const view = engine.visibleChunks();
        const v = engine.view;
        const here: [number, number] = [Math.floor(v.x / WORLD.chunk), Math.floor(v.z / WORLD.chunk)];
        // the area drawn: all land and the view, with a margin of sea
        let cx0 = here[0];
        let cx1 = here[0];
        let cz0 = here[1];
        let cz1 = here[1];
        for (const [cx, cz] of [...land.current.chunks, ...view]) {
            cx0 = Math.min(cx0, cx);
            cx1 = Math.max(cx1, cx);
            cz0 = Math.min(cz0, cz);
            cz1 = Math.max(cz1, cz);
        }
        cx0 -= MARGIN;
        cz0 -= MARGIN;
        cx1 += MARGIN;
        cz1 += MARGIN;
        const cell = Math.max(0.5, Math.min(W / (cx1 - cx0 + 1), H / (cz1 - cz0 + 1)));
        // centred: the spare room is shared on both sides
        const x0 = cx0 - (W / cell - (cx1 - cx0 + 1)) / 2;
        const z0 = cz0 - (H / cell - (cz1 - cz0 + 1)) / 2;
        frame.current = { x0, z0, cell };
        g.fillStyle = '#0b6fa8';
        g.fillRect(0, 0, W, H);
        const area = WORLD.chunk * WORLD.chunk;
        for (const [cx, cz, n] of land.current.chunks) {
            const share = Math.min(1, n / area);
            g.fillStyle = `rgb(${Math.round(70 + 40 * share)}, ${Math.round(150 + 60 * share)}, ${Math.round(70 + 10 * share)})`;
            g.fillRect((cx - x0) * cell, (cz - z0) * cell, Math.max(1, cell), Math.max(1, cell));
        }
        // the part in view
        if (view.length) {
            let a = Infinity;
            let b = -Infinity;
            let c = Infinity;
            let d = -Infinity;
            for (const [cx, cz] of view) {
                a = Math.min(a, cx);
                b = Math.max(b, cx);
                c = Math.min(c, cz);
                d = Math.max(d, cz);
            }
            g.strokeStyle = 'rgba(255,255,255,0.9)';
            g.lineWidth = 1.5;
            g.strokeRect((a + 1 - x0) * cell, (c + 1 - z0) * cell, Math.max(2, (b - a - 1) * cell), Math.max(2, (d - c - 1) * cell));
        }
        const dot = (x: number, z: number, colour: string, r: number) => {
            g.fillStyle = colour;
            g.beginPath();
            g.arc((x / WORLD.chunk - x0) * cell, (z / WORLD.chunk - z0) * cell, r, 0, Math.PI * 2);
            g.fill();
        };
        const home = land.current.home;
        if (home) dot(home[0], home[1], '#ffd34d', 3);
        // TG_013 stage 7: the account's own home: a gold diamond with a dark edge
        const mine = homeRef.current;
        if (mine) {
            const px = (mine[0] / WORLD.chunk - x0) * cell;
            const pz = (mine[1] / WORLD.chunk - z0) * cell;
            g.save();
            g.translate(px, pz);
            g.rotate(Math.PI / 4);
            g.fillStyle = '#ffd34d';
            g.strokeStyle = '#3a2a00';
            g.lineWidth = 1;
            g.fillRect(-3.5, -3.5, 7, 7);
            g.strokeRect(-3.5, -3.5, 7, 7);
            g.restore();
        }
        dot(v.x, v.z, '#ffffff', 2.5);
    }, [engine]);

    useEffect(() => {
        draw();
    }, [draw, homeAt]);
    useEffect(() => {
        let stale = false;
        const read = () =>
            fetchWorldState(true)
                .then((s) => {
                    if (stale) return;
                    land.current = { chunks: s.landChunks ?? [], home: s.home };
                    setError(false);
                    draw();
                })
                .catch(() => !stale && setError(true));
        void read();
        const timer = setInterval(read, REFRESH_MS);
        // the frame follows the view (at most once a frame)
        let queued = 0;
        subscribe(() => {
            if (!queued) queued = requestAnimationFrame(() => ((queued = 0), draw()));
        });
        draw();
        return () => {
            stale = true;
            clearInterval(timer);
            if (queued) cancelAnimationFrame(queued);
            subscribe(null);
        };
    }, [draw, subscribe]);

    const go = (e: React.MouseEvent<HTMLCanvasElement>) => {
        const f = frame.current;
        if (!f) return;
        const rect = e.currentTarget.getBoundingClientRect();
        // a small screen draws the map smaller than its W×H
        const x = (((e.clientX - rect.left) * (W / rect.width)) / f.cell + f.x0) * WORLD.chunk;
        const z = (((e.clientY - rect.top) * (H / rect.height)) / f.cell + f.z0) * WORLD.chunk;
        engine.setView({ x: Math.round(x), z: Math.round(z) });
    };

    return (
        <div className="world-minimap" role="dialog" aria-label={t('world.map.title')}>
            <canvas ref={canvas} style={{ width: W, height: H }} onClick={go} title={t('world.map.hint')} />
            <button type="button" className="world-notice-close" onClick={onClose} aria-label={t('world.close')}>
                ×
            </button>
            {error && <span className="world-minimap-error">{t('world.errors.generic')}</span>}
        </div>
    );
}
