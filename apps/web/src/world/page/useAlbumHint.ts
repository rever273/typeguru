import { useEffect, useRef, useState } from 'react';
import type { WorldState } from '@typeguru/contracts';
import { ALBUM_HINT_MS, ALBUM_HINT_PREFIX, store, type Opening } from '../worldPageConfig';

/** the letter album's button draws attention to itself for a moment, once, for an account that has neither built nor earned anything yet */
export function useAlbumHint({ state, editedWorld, loading, failed, albumOpen }: {
    state: WorldState | null;
    editedWorld: boolean;
    loading: Opening | null;
    failed: string | null;
    albumOpen: boolean;
}) {
    const [albumHintActive, setAlbumHintActive] = useState(false);
    const albumSeen = useRef(false);
    const albumHintKey = state?.signedIn && state.albumHintKey && !editedWorld
        && state.wallet.built === 0 && state.wallet.earned === 0
        ? ALBUM_HINT_PREFIX + state.albumHintKey : null;
    useEffect(() => {
        if (!albumHintKey || loading || failed || albumOpen || albumSeen.current) {
            setAlbumHintActive(false);
            return;
        }
        let timer: number | undefined;
        const showHint = () => {
            if (document.hidden || store.get(albumHintKey, false)) return;
            store.set(albumHintKey, true);
            setAlbumHintActive(true);
            timer = window.setTimeout(() => setAlbumHintActive(false), ALBUM_HINT_MS);
            document.removeEventListener('visibilitychange', showHint);
        };
        document.addEventListener('visibilitychange', showHint);
        showHint();
        return () => {
            document.removeEventListener('visibilitychange', showHint);
            window.clearTimeout(timer);
        };
    }, [albumHintKey, loading, failed, albumOpen]);
    /** the album was opened: no hint any more */
    const seen = () => {
        albumSeen.current = true;
        if (albumHintKey) store.set(albumHintKey, true);
    };
    return { active: albumHintActive && !!albumHintKey, seen };
}
