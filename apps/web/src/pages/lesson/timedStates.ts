/** States of the lesson that end by themselves: a short message and the lit key of a clicked letter. */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { KeyPeek } from '../../components/TypingKeyboard';

/** a short, unobtrusive message: `show()` displays it for `ms`, then it disappears by itself */
export function useToast(ms = 3000): [boolean, () => void] {
    const [on, setOn] = useState(false);
    const timer = useRef<number | undefined>(undefined);
    const show = useCallback(() => {
        setOn(true);
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setOn(false), ms);
    }, [ms]);
    useEffect(() => () => window.clearTimeout(timer.current), []);
    return [on, show];
}

/** a click on a letter chip lights that letter's key for two seconds in place of the next key; typing ends it at once */
export function useKeyPeek(): [KeyPeek | null, (letter: string) => void] {
    const [peek, setPeek] = useState<KeyPeek | null>(null);
    const pickLetter = useCallback((letter: string) => setPeek({ letter, at: Date.now() }), []);
    useEffect(() => {
        if (!peek) return;
        const timer = window.setTimeout(() => setPeek(null), 2000);
        const stop = () => setPeek(null);
        window.addEventListener('keydown', stop, true);
        return () => {
            window.clearTimeout(timer);
            window.removeEventListener('keydown', stop, true);
        };
    }, [peek]);
    return [peek, pickLetter];
}
