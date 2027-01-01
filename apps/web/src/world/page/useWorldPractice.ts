import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { WorldState } from '@typeguru/contracts';
import { fetchWorldState } from '../../api';
import { askPastCache } from '../../lazyPage';
import type { WorldWallets } from './useWorldWallet';

/**
 * D12: opens the lesson's window. Its file first: after a release the old one is gone (lazyPage.tsx), and a window that cannot be fetched
 * must not take the world with it. The page is reloaded only while the person is still in the world (`left`: they went elsewhere).
 */
export function openPracticeWindow(load: () => Promise<unknown>, reload: (left: () => boolean) => Promise<boolean>, left: () => boolean, open: () => void, failed: () => void): void {
    void load().then(open, async (error: unknown) => {
        askPastCache(error);
        if (!left() && !(await reload(left)) && !left()) failed();
    });
}

/** the lesson over the world: whether it is open, and the points and letters it brings, shown without leaving the page */
export function useWorldPractice({ seq, applyServer }: WorldWallets, setState: Dispatch<SetStateAction<WorldState | null>>) {
    const [practising, setPractising] = useState(false);
    const typingRef = useRef(false);
    typingRef.current = practising;
    const [lessons, setLessons] = useState(0);
    // said after every saved lesson, also one that waited in the queue
    useEffect(() => {
        const onSaved = () => {
            setLessons((n) => n + 1);
            const stamp = ++seq.current.sent;
            void fetchWorldState()
                .then((fresh) => {
                    applyServer(stamp, fresh.wallet, fresh.figures);
                    // the letters open more blocks; somebody the server did not know before the lesson may build now
                    setState((s) => (s ? { ...s, progress: fresh.progress, canEdit: fresh.canEdit } : s));
                })
                .catch(() => {}); // the next poll brings the points
        };
        window.addEventListener('tg:xp', onSaved);
        return () => window.removeEventListener('tg:xp', onSaved);
    }, [applyServer, seq, setState]);
    return { practising, setPractising, typingRef, lessons };
}
