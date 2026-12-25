import { useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { useTranslation } from 'react-i18next';
import type { WorldState } from '@typeguru/contracts';
import { blockType, isSpecial, isUnlocked, type LetterPrice, type UnlockProgress } from '@typeguru/core';
import { fetchWorldState } from '../../api';
import { currentLocale } from '../../i18n';
import { lockText } from '../locks';
import { NO_PROGRESS, type LiveView, type Mode, type Notice } from '../worldPageConfig';

/** the tool and the block in hand, its turn, and what stands in the way of taking a block (letters not opened, D167; an album too thin, D191) */
export function useBlockInHand({ state, setState, adminOn, ideasOpen, albumHaveRef, show, fmt }: {
    state: WorldState | null;
    setState: Dispatch<SetStateAction<WorldState | null>>;
    adminOn: boolean;
    ideasOpen: boolean;
    albumHaveRef: RefObject<Record<string, number>>;
    show: (n: Notice) => void;
    fmt: (n: number) => string;
}) {
    const { t } = useTranslation();
    const [mode, setMode] = useState<Mode>('build');
    // no block is chosen at first: the cursor only looks around (D133); a click on the chosen card lets go of it again
    const [typeId, setTypeId] = useState<string | null>(null);
    const [rot, setRot] = useState(0);
    const live = useRef<LiveView>({ mode, typeId, rot, state, adminOn, ideasOpen });
    live.current = { mode, typeId, rot, state, adminOn, ideasOpen };
    /** D167/D172: the notice for a special piece this person has not opened yet, or null (open, not special, or admin mode) */
    const lockOf = (id: string | null | undefined, s: { progress?: UnlockProgress } | null = live.current.state): Notice | null => {
        const b = id ? blockType(id) : undefined;
        const have = s?.progress ?? NO_PROGRESS;
        if (!b || !isSpecial(b) || live.current.adminOn || isUnlocked(b, have)) return null;
        return {
            ...lockText(b, have, t(`worldBlocks.${b.id}`), (v) => v.toLocaleString(currentLocale()), (key, values) => t(key, values)),
            tone: 'info',
            practice: true,
        };
    };
    /** D191: the notice when the album cannot pay for a rare piece */
    const rareShort = (p: LetterPrice): Notice => {
        const have = Object.values(albumHaveRef.current).filter((v) => v > 0);
        return {
            key: 'world.rare.notEnough',
            values: { total: fmt(p.total), kinds: fmt(p.kinds), have: fmt(have.reduce((a, b) => a + b, 0)), haveKinds: fmt(have.length) },
            tone: 'bad',
            practice: true,
        };
    };
    /** back to looking around; the card keeps no focus ring (a key press would otherwise show it as if still chosen) */
    const release = () => {
        setTypeId(null);
        setMode('build');
        const el = document.activeElement;
        if (el instanceof HTMLElement && el.closest('.world-palette')) el.blur();
    };
    /** takes a block in hand; a click on the chosen one lets go of it (back to looking around). It reads only refs, so an older one works too */
    const choose = (id: string) => {
        if (id === live.current.typeId && live.current.mode === 'build') {
            release();
            return;
        }
        // D167: a locked piece is not taken in hand: the notice says what opens it. The progress may have grown in another tab since the
        // page opened: it is read again once (two rows) before saying no
        const lock = lockOf(id);
        if (lock) {
            void fetchWorldState()
                .then((fresh) => {
                    setState((s) => (s ? { ...s, progress: fresh.progress } : s));
                    const still = lockOf(id, fresh);
                    if (still) return show(still);
                    // the ref follows the state only on the next render: set it now, so the choice below sees the piece open
                    if (live.current.state) live.current.state = { ...live.current.state, progress: fresh.progress };
                    choose(id);
                })
                .catch(() => show(lock));
            return;
        }
        setTypeId(id);
        setMode('build');
        if (!blockType(id)?.rotatable) setRot(0);
    };
    /** takes the block a plan asks for, turned as it stands there */
    const pick = (type: string, rotation: number) => {
        if (typeId !== type || mode !== 'build') choose(type);
        if (blockType(type)?.rotatable && !lockOf(type)) setRot(rotation);
    };
    return { mode, setMode, typeId, rot, setRot, live, lockOf, rareShort, release, choose, pick };
}
