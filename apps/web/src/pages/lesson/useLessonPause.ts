/** The pause of a lesson and the last report opened over it (the lesson waits until it is closed); the clock of a test. */
import { useCallback, useRef, useState, type RefObject } from 'react';
import type { Engine } from './typingEngine';

export function useLessonPause(engine: RefObject<Engine>, finishing: RefObject<boolean>, autoReport: boolean, onReportOpened?: () => void) {
    const [reportOpen, setReportOpen] = useState(autoReport);
    const reportOpenRef = useRef(autoReport);
    const [paused, setPaused] = useState(autoReport);
    const pausedRef = useRef(autoReport);
    const togglePause = useCallback(
        () =>
            setPaused((p) => {
                pausedRef.current = !p;
                engine.current.lastKeyTime = null; // the interval across a pause is never key time
                return !p;
            }),
        [],
    );

    const resume = useCallback(() => {
        pausedRef.current = false;
        engine.current.lastKeyTime = null;
        setPaused(false);
    }, []);

    // a test's clock runs from its first key to its last, but not while the last test's report is open over it: the time it was open is
    // moved out of the test (its start moves on by as much)
    const reportOpenedAt = useRef<number | null>(null);
    /** the test's time so far: 0 before its first key, still while the report is open and after the last key */
    const testTime = useCallback(() => {
        const e = engine.current;
        if (e.testFrom == null) return 0;
        return finishing.current ? e.activeMs : Math.max(0, (reportOpenedAt.current ?? performance.now()) - e.testFrom);
    }, []);
    const openReport = useCallback(() => {
        onReportOpened?.();
        pausedRef.current = true;
        engine.current.lastKeyTime = null;
        if (engine.current.testFrom != null) reportOpenedAt.current = performance.now();
        setPaused(true);
        reportOpenRef.current = true;
        setReportOpen(true);
    }, [onReportOpened]);
    const closeReport = useCallback(() => {
        const e = engine.current;
        if (reportOpenedAt.current != null && e.testFrom != null) e.testFrom += performance.now() - reportOpenedAt.current;
        reportOpenedAt.current = null;
        reportOpenRef.current = false;
        setReportOpen(false);
        pausedRef.current = false;
        setPaused(false);
    }, []);
    return { paused, pausedRef, setPaused, reportOpen, reportOpenRef, togglePause, resume, testTime, openReport, closeReport };
}

export type LessonPause = ReturnType<typeof useLessonPause>;
