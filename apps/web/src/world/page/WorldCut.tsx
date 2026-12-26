import { useEffect, useRef, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { WORLD } from '@typeguru/core';
import type { WorldEngine } from '../engine';
import { rangeFill } from '../../components/rangeFill';

type Cut = { y: number; max: number };

export function useCutaway(engineRef: RefObject<WorldEngine | null>) {
    // a cutaway by layers (only this page's view): the highest layer shown and the top of the slider
    const [cut, setCutState] = useState<Cut | null>(null);
    const setCut = (next: Cut | null) => {
        setCutState(next);
        engineRef.current?.setCut(next ? next.y : null);
    };
    // the mouse wheel over the slider moves it a layer a notch (a native listener: React's wheel listeners cannot stop the page scrolling)
    const cutPanel = useRef<HTMLDivElement | null>(null);
    const cutRef = useRef(cut);
    cutRef.current = cut;
    const cutOn = cut !== null;
    useEffect(() => {
        const panel = cutPanel.current;
        if (!cutOn || !panel) return;
        const onWheel = (e: WheelEvent) => {
            const now = cutRef.current;
            if (!now || e.deltaY === 0) return;
            e.preventDefault();
            const y = Math.max(0, Math.min(now.max, now.y + (e.deltaY < 0 ? 1 : -1)));
            if (y !== now.y) setCut({ y, max: now.max });
        };
        panel.addEventListener('wheel', onWheel, { passive: false });
        return () => panel.removeEventListener('wheel', onWheel);
    }, [cutOn]);
    const toggleCut = () => {
        const engine = engineRef.current;
        if (cut || !engine) return setCut(null);
        const max = Math.max(1, Math.min(WORLD.maxY, engine.topLayer()));
        setCut({ y: max, max });
    };
    return { cut, setCut, cutPanel, toggleCut };
}

/** the slider of the cutaway by layers: the highest layer shown and the top of the slider */
export function WorldCut({ cut, setCut, panel }: { cut: Cut; setCut: (next: Cut | null) => void; panel: RefObject<HTMLDivElement | null> }) {
    const { t } = useTranslation();
    return (
        <div className="world-cut" role="group" aria-label={t('world.cut.button')} ref={panel} title={t('world.cut.layer', { layer: cut.y })}>
            <button type="button" className="world-notice-close" onClick={() => setCut(null)} title={t('world.cut.off')} aria-label={t('world.cut.off')}>
                ×
            </button>
            <input
                type="range"
                min={0}
                max={cut.max}
                step={1}
                value={cut.y}
                style={rangeFill(cut.y, 0, cut.max)}
                onChange={(e) => setCut({ y: Number(e.target.value), max: cut.max })}
                aria-label={t('world.cut.layer', { layer: cut.y })}
                aria-valuetext={t('world.cut.layer', { layer: cut.y })}
            />
            <span className="world-cut-value" aria-hidden="true">{cut.y}</span>
        </div>
    );
}
