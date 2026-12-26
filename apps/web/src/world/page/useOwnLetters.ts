import { capital } from '../../components/letterCase';
import { useEffect, useRef, useState, type RefObject } from 'react';
import type { WorldHomeState, WorldLetters, WorldState } from '@typeguru/contracts';
import { collectWorldLetter, fetchWorldLetters } from '../../api';
import type { WorldEngine } from '../engine';
import type { DropHome } from '../letterDrops';
import { sameValue, type Notice } from '../worldPageConfig';

/** the letters lying around the homes in view and the ones in the viewer's album */
export function useOwnLetters({ engineRef, state, home, show, fmt }: {
    engineRef: RefObject<WorldEngine | null>;
    state: WorldState | null;
    home: WorldHomeState | null;
    show: (n: Notice) => void;
    fmt: (n: number) => string;
}) {
    // TG_014: the letters around the homes in view (from the plots read) and the viewer's own (their album read): own ones are clickable
    const plotLetters = useRef<DropHome[]>([]);
    const [ownLetters, setOwnLetters] = useState<WorldLetters['waiting']>([]);
    const pushDrops = useRef<() => void>(() => {});
    pushDrops.current = () => {
        const engine = engineRef.current;
        if (!engine) return;
        const own = home?.status === 'completed' && home.key && home.plot ? home : null;
        const homes: DropHome[] = plotLetters.current.filter((h) => h.key !== own?.key);
        if (own && ownLetters.length) homes.push({ key: own.key!, plot: own.plot!, tree: own.tree, letters: ownLetters });
        engine.setLetterDrops(homes, new Set(ownLetters.map((l) => l[0])));
    };
    useEffect(() => pushDrops.current(), [ownLetters, home]);
    // D191: the letters in the viewer's album ("lang:letter" -> count): rare pieces are paid with them
    const [albumHave, setAlbumHave] = useState<Record<string, number>>({});
    const albumHaveRef = useRef(albumHave);
    albumHaveRef.current = albumHave;
    const refreshOwnLetters = useRef<() => void>(() => {});
    // only the newest album read is applied (an older answer arriving last would undo a newer deduction)
    const lettersSeq = useRef(0);
    refreshOwnLetters.current = () => {
        if (!state?.signedIn) return;
        const seqNow = ++lettersSeq.current;
        fetchWorldLetters()
            .then((a) => {
                if (seqNow !== lettersSeq.current) return;
                if (home?.status === 'completed') setOwnLetters((prev) => (sameValue(prev, a.waiting) ? prev : a.waiting));
                const have: Record<string, number> = {};
                for (const p of a.pages) for (const [letter, count] of Object.entries(p.letters)) if (count > 0) have[`${p.lang}:${letter}`] = count;
                setAlbumHave((prev) => (sameValue(prev, have) ? prev : have));
            })
            .catch(() => {});
    };
    useEffect(() => {
        refreshOwnLetters.current();
        // new letters come every five minutes at most (the server's fold); without a finished home none come
        if (home?.status !== 'completed') return;
        const timer = window.setInterval(() => refreshOwnLetters.current(), 150_000);
        return () => window.clearInterval(timer);
    }, [state?.signedIn, home?.status]);
    // TG_014: picking up one's own letter: it rises into the album; a letter already gone just disappears
    const onLetter = useRef<(id: number) => void>(() => {});
    onLetter.current = (id) => {
        engineRef.current?.collectLetter(id);
        setOwnLetters((prev) => prev.filter((l) => l[0] !== id));
        collectWorldLetter(id)
            .then((r) => {
                const picked = r.picked;
                if (!picked) return;
                setAlbumHave((prev) => ({ ...prev, [`${picked.lang}:${picked.letter}`]: picked.count }));
                show({ key: 'world.album.picked', values: { letter: capital(picked.letter), n: fmt(r.total) }, tone: 'info' });
            })
            .catch(() => refreshOwnLetters.current());
    };
    return { plotLetters, pushDrops, albumHave, setAlbumHave, albumHaveRef, refreshOwnLetters, onLetter };
}
