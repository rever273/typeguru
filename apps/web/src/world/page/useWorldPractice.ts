import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { WorldState } from '@typeguru/contracts';
import { fetchWorldState } from '../../api';
import type { WorldWallets } from './useWorldWallet';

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
