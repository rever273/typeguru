import { useEffect, useRef } from 'react';
import { ideasOfTab, type Idea } from './ideas';
import { markWorldVisited } from '../components/worldInvites';

export const IDEAS_DELAY = 90_000;
export const previewIdeas = import.meta.env.DEV && typeof location !== 'undefined' &&
    new URLSearchParams(location.search).get('goalPreview') === 'ideas-due';

export function pickIdea(random = Math.random): Idea {
    const choices = [...ideasOfTab('simple'), ...ideasOfTab('complex')];
    return choices[Math.floor(random() * choices.length)]!;
}

// Pausing never spends hidden time. Zero is reserved for a suggestion already seen or explored.
export function scheduleIdeaHint(key: string, deliver: () => void) {
    let timer: number | undefined;
    let started: number | undefined;
    const pause = () => {
        window.clearTimeout(timer);
        if (started === undefined) return;
        const elapsed = performance.now() - started;
        started = undefined;
        try {
            const left = Number(localStorage.getItem(key) ?? IDEAS_DELAY);
            if (left > 0) localStorage.setItem(key, String(Math.max(1, left - elapsed)));
        } catch { /* optional hint */ }
    };
    const resume = () => {
        if (document.hidden || started !== undefined) return;
        try {
            const left = Number(localStorage.getItem(key) ?? IDEAS_DELAY);
            if (!(left > 0 && left <= IDEAS_DELAY)) return;
            started = performance.now();
            timer = window.setTimeout(() => {
                try {
                    if (document.hidden || localStorage.getItem(key) === '0') return;
                } catch { return; }
                deliver();
            }, left);
        } catch { /* unavailable storage: avoid repeated prompts */ }
    };
    const visibility = () => document.hidden ? pause() : resume();
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', pause);
    window.addEventListener('pageshow', resume);
    resume();
    return () => {
        pause();
        document.removeEventListener('visibilitychange', visibility);
        window.removeEventListener('pagehide', pause);
        window.removeEventListener('pageshow', resume);
    };
}

export function useIdeasNotice(homeKey: string | undefined, busy: boolean, explored: boolean, visible: boolean,
    deliver: (idea: Idea) => void) {
    const callback = useRef(deliver);
    callback.current = deliver;
    const previewed = useRef(false);
    useEffect(() => {
        if (!(import.meta.env.DEV && new URLSearchParams(location.search).has('goalPreview'))) markWorldVisited();
    }, []);
    useEffect(() => {
        if (previewIdeas) {
            if (!busy && !previewed.current) {
                previewed.current = true;
                callback.current(pickIdea());
            }
            return;
        }
        if (!homeKey) return;
        const key = 'tg_ideas_hint_v1.' + homeKey;
        if (visible || explored) {
            try { localStorage.setItem(key, '0'); } catch { /* unavailable */ }
            return;
        }
        if (!busy) return scheduleIdeaHint(key, () => callback.current(pickIdea()));
    }, [homeKey,busy,explored,visible]);
}
