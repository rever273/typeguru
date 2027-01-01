import { useEffect, useRef, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { blockType } from '@typeguru/core';
import type { Hover, WorldEngine } from '../engine';
import { explorer } from '../explorer';
import { letterWords, maybeWord, typedWord, WORD_BUFFER, type LetterWord } from '../letterWords';
import type { WorldListeners } from './useWorldEngine';
import { hotkeyAction } from '../../hotkeys';
import type { LiveView, Target } from '../worldPageConfig';
import { playWordSound } from '../worldSounds';

/** how long the shortcut of the practice waits for the second letter of a word in view */
const WORD_WAIT_MS = 600;
/** the moves of a tried design */
const NUDGES: Partial<Record<string, [number, number]>> = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };

/** the keyboard over the world; its listeners stay for the life of the page, so everything they read is a ref or a setter */
export function useWorldKeys({ engineRef, live, soundRef, tryingRef, tryKeys, keyActRef, takeBackRef, shiftRef, onHover, lastHover, setRot, setPending, setIdeasOpen, release, typingRef, onPractice }: {
    engineRef: RefObject<WorldEngine | null>;
    live: RefObject<LiveView>;
    soundRef: RefObject<boolean>;
    /** a design is being tried on the map: the keys turn, move and leave it */
    tryingRef: RefObject<boolean>;
    tryKeys: RefObject<{ rotate: () => void; cancel: () => void; nudge: (dx: number, dz: number) => void }>;
    keyActRef: RefObject<(kind: 'build' | 'destroy') => void>;
    takeBackRef: RefObject<() => boolean>;
    shiftRef: RefObject<boolean>;
    onHover: WorldListeners['onHover'];
    lastHover: RefObject<Hover>;
    setRot: Dispatch<SetStateAction<number>>;
    setPending: (target: Target | null) => void;
    setIdeasOpen: (open: boolean) => void;
    release: () => void;
    /** a lesson is open over the world: every key is its own */
    typingRef: RefObject<boolean>;
    onPractice: () => void;
}): void {
    const practiceRef = useRef(onPractice);
    practiceRef.current = onPractice;
    // the Easter egg "type what you see": the letters typed lately and the words spelled in letter blocks in view (re-read every 1.5 s at most)
    const typed = useRef({ buffer: '', at: 0, words: [] as LetterWord[], read: 0, cells: new Map<string, { x: number; y: number; z: number; rot: number; type: string }>() });
    /** a letter typed while looking around; true when it continues or ends a word in view (its hotkey, if any, is then left alone) */
    const typeLetter = (ch: string): boolean => {
        const engine = engineRef.current;
        if (!engine) return false;
        const now = performance.now();
        const st = typed.current;
        if (now - st.at > 2000) st.buffer = '';
        st.at = now;
        st.buffer = (st.buffer + ch).slice(-WORD_BUFFER);
        if (now - st.read > 1500) {
            const cells = engine.letterCellsInView();
            st.cells = new Map(cells.map((c) => [`${c.x},${c.y},${c.z}`, c]));
            st.words = letterWords(cells);
            st.read = now;
        }
        if (!st.words.length) return false;
        const { match, started } = typedWord(st.buffer, st.words);
        if (!match) return started;
        st.buffer = '';
        explorer.word(match.word);
        engine.playWord(match.cells.map((c) => st.cells.get(`${c.x},${c.y},${c.z}`)!).filter(Boolean));
        if (soundRef.current) playWordSound(match.word.length);
        return true;
    };

    // the keys are chosen in the settings (hotkeys.ts). By default R turns the block, B builds and X destroys where the pointer is (from the
    // other tool the first press switches), Escape drops a chosen cell, Ctrl+Z undoes
    useEffect(() => {
        // Shift changes the build target to the cell under the block: the preview follows it at once
        const onShift = (e: KeyboardEvent) => {
            if (typingRef.current || e.key !== 'Shift' || shiftRef.current === (e.type === 'keydown')) return;
            shiftRef.current = e.type === 'keydown';
            onHover.current(lastHover.current);
        };
        window.addEventListener('keydown', onShift);
        window.addEventListener('keyup', onShift);
        // released in another window (Win+Shift+S), its keyup never comes
        const onBlur = () => {
            if (!shiftRef.current) return;
            shiftRef.current = false;
            onHover.current(lastHover.current);
        };
        window.addEventListener('blur', onBlur);
        let opening = 0;
        const openPractice = () => {
            if (!typingRef.current && !document.querySelector('[aria-modal="true"], dialog[open]')) practiceRef.current();
        };
        const onKey = (e: KeyboardEvent) => {
            if (typingRef.current) return;
            if (e.key === 'Escape' && live.current.ideasOpen) {
                setIdeasOpen(false);
                e.preventDefault();
                return;
            }
            if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || (e.target instanceof HTMLElement && e.target.isContentEditable)) return;
            const action = hotkeyAction('world', e);
            const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
            // the Easter egg: typing a word spelled with letter blocks in view makes them light up (by the key's place: any layout)
            const letter = plain && !tryingRef.current && !live.current.typeId && live.current.mode === 'build' && /^Key[A-Z]$/.test(e.code) && !e.repeat ? e.code.slice(3).toLowerCase() : null;
            if (letter && typeLetter(letter)) {
                window.clearTimeout(opening);
                e.preventDefault();
                return;
            }
            if (!action) return;
            if (action === 'practice') {
                if (e.repeat || document.querySelector('[aria-modal="true"], dialog[open]')) return; // the album or another window is open
                e.preventDefault();
                window.clearTimeout(opening);
                // the letter may begin a word that stands in view: a moment for its second letter
                if (letter && maybeWord(letter, typed.current.words)) opening = window.setTimeout(openPractice, WORD_WAIT_MS);
                else practiceRef.current();
                return;
            }
            if (action === 'undo') {
                if (takeBackRef.current()) e.preventDefault();
                return;
            }
            if (tryingRef.current) {
                const nudge = NUDGES[action];
                if (action === 'rotate') tryKeys.current.rotate();
                else if (action === 'cancel') tryKeys.current.cancel();
                else if (nudge) tryKeys.current.nudge(...nudge);
                else return;
                e.preventDefault();
                return;
            }
            if (action === 'rotate' && live.current.typeId && blockType(live.current.typeId)?.rotatable) setRot((v) => (v + 1) % 4);
            else if (action === 'build' || action === 'destroy') {
                if (!e.repeat) keyActRef.current(action); // a held key acts once
            } else if (action === 'cancel') {
                // lets go of everything: back to the looking cursor
                setPending(null);
                engineRef.current?.setGhost(null);
                release();
            } else return;
            e.preventDefault();
        };
        window.addEventListener('keydown', onKey);
        return () => {
            window.clearTimeout(opening);
            window.removeEventListener('keydown', onKey);
            window.removeEventListener('keydown', onShift);
            window.removeEventListener('keyup', onShift);
            window.removeEventListener('blur', onBlur);
        };
    }, []);
}
