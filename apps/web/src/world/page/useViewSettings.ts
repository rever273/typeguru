import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { WorldState } from '@typeguru/contracts';
import type { WorldEngine } from '../engine';
import { DRAG_KEY, QUALITY_KEY, store, type Notice } from '../worldPageConfig';

/** how the map is drawn and what a drag does, both kept in this browser: a device that cannot keep up falls back to the plain look */
export function useViewSettings(engineRef: RefObject<WorldEngine | null>, state: WorldState | null, show: (n: Notice) => void) {
    // the main button moves the view; while this is on, it turns the view (D127)
    const [dragRotate, setDragRotate] = useState(() => store.get<boolean>(DRAG_KEY, false));
    // D145: shadows and relief by default on every device; one that really cannot keep up falls back to the plain look by itself
    const [quality, setQualityState] = useState<'beautiful' | 'simple'>(() => store.get<'beautiful' | 'simple'>(QUALITY_KEY, 'beautiful'));
    const softwareChecked = useRef(false);
    const setQuality = useCallback((q: 'beautiful' | 'simple') => {
        store.set(QUALITY_KEY, q);
        setQualityState(q);
    }, []);
    useEffect(() => {
        const engine = engineRef.current;
        if (!engine) return;
        // a browser drawing on the CPU (hardware acceleration off): simple graphics unless the person chose a look, and a word on why it is slow
        if (!softwareChecked.current) {
            softwareChecked.current = true;
            if (engine.softwareRendering) {
                show({ key: 'world.softwareRender', tone: 'info' });
                if (store.get<string | null>(QUALITY_KEY, null) === null && quality === 'beautiful') {
                    setQuality('simple');
                    return;
                }
            }
        }
        engine.setQuality(quality);
        engine.onSlow = () => {
            setQuality('simple');
            show({ key: 'world.slowSwitched', tone: 'info' });
        };
    }, [quality, state, show, setQuality]);

    useEffect(() => {
        engineRef.current?.setDragMode(dragRotate ? 'rotate' : 'pan');
        store.set(DRAG_KEY, dragRotate);
    }, [dragRotate, state]);
    return { quality, setQuality, dragRotate, setDragRotate };
}
