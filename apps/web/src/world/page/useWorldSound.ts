import { useEffect, useRef, useState, type RefObject } from 'react';
import type { WorldEngine } from '../engine';
import { explorer } from '../explorer';
import { SOUND_KEY, store } from '../worldPageConfig';
import { playLifeSound, setWorldSoundSink, WorldAmbience } from '../worldSounds';

/** TypeWorld's sound switch, kept in this browser (the ref is for callbacks that outlive a render) */
export function useSoundSwitch() {
    const [soundOn, setSoundOn] = useState(() => store.get<boolean>(SOUND_KEY, true));
    const soundRef = useRef(soundOn);
    const toggleSound = () => {
        const enabled = !soundRef.current;
        soundRef.current = enabled;
        setSoundOn(enabled);
        store.set(SOUND_KEY, enabled);
    };
    return { soundOn, soundRef, toggleSound };
}

/** what is heard while the world is open: places and life near the middle of the view; the explorer's notebook counts the time here too */
export function useWorldAmbience(engineRef: RefObject<WorldEngine | null>, soundRef: RefObject<boolean>): void {
    // the sounds of places near the middle of the view (a fountain, the monument's building site), and the time spent looking around
    useEffect(() => {
        const ambience = new WorldAmbience();
        let lastInput = performance.now();
        const input = () => (lastInput = performance.now());
        for (const kind of ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const) window.addEventListener(kind, input, { passive: true });
        const sound = setInterval(() => {
            const engine = engineRef.current;
            const seen = document.visibilityState === 'visible';
            ambience.set(engine ? engine.soundLevels() : { fountain: 0, construction: 0, traffic: 0 }, soundRef.current && seen);
        }, 500);
        // the birds, the cat, the sea and the fireworks are heard when they happen near the middle of the view
        setWorldSoundSink((kind, x, z) => {
            const engine = engineRef.current;
            if (engine && soundRef.current && document.visibilityState === 'visible') playLifeSound(kind, engine.soundLevelAt(x, z));
        });
        const clock = setInterval(() => {
            if (document.visibilityState === 'visible' && performance.now() - lastInput < 120_000) explorer.time(5);
        }, 5000);
        return () => {
            clearInterval(sound);
            clearInterval(clock);
            for (const kind of ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const) window.removeEventListener(kind, input);
            ambience.dispose();
            setWorldSoundSink(null);
        };
    }, []);
}
