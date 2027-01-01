/** The frame round the lesson: it moves softly to its new height when another screen or lesson takes its place. */
import { useLayoutEffect, useRef } from 'react';

export function usePracticeFrame(screen: unknown, error: unknown) {
    const gameFrame = useRef<HTMLDivElement>(null);
    const previousHeight = useRef(0);
    useLayoutEffect(() => {
        const frame = gameFrame.current;
        if (!frame || typeof ResizeObserver === 'undefined') return;
        const first = frame.firstElementChild;
        // the lesson stands in a wrapper without a box of its own (display: contents), whose height is always 0
        const content = first && getComputedStyle(first).display === 'contents' ? first.firstElementChild : first;
        if (!content) return;
        const oldHeight = previousHeight.current;
        const height = content.getBoundingClientRect().height;
        if (oldHeight && Math.abs(oldHeight - height) > 3 && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            const motion = frame.animate({ height: [`${oldHeight}px`, `${height}px`] }, { duration: 180, easing: 'ease-out' });
            const observer = new ResizeObserver(() => {
                if (Math.abs(content.getBoundingClientRect().height - height) > 3) motion.cancel();
            });
            observer.observe(content);
            motion.finished.catch(() => undefined).finally(() => observer.disconnect());
        }
        const observer = new ResizeObserver(() => {
            previousHeight.current = content.getBoundingClientRect().height;
        });
        previousHeight.current = height;
        observer.observe(content);
        return () => {
            observer.disconnect();
            frame.getAnimations().forEach((animation) => animation.cancel());
        };
    }, [screen, error]);
    return gameFrame;
}
