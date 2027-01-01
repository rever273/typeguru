/**
 * The keys of a lesson: typed characters, the shortcuts, Esc and Enter for the pause, and the pause by itself when the person leaves. The
 * listeners are in the capture phase; a phone's on-screen keyboard hands its characters over through the touch field.
 */
import { TYPING_PROFILES, type TypingLanguage } from '@typeguru/contracts';
import { useEffect, useRef, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { trackPracticeFunnel } from '../../analytics';
import type { TypingKeysStartResponse } from '../../api';
import { clearDeadKeyInput, focusDeadKeyInput, isTouchDevice, setTouchHandler, typingInputTime, type TypingInputTime } from '../../components/touchTyping';
import { noticeKeyboard } from '../../components/phone';
import { isAccentOf, isMark, keyFor, readKeyboardLayout, resolveLayout, takesDeadKey, typedWithModifier } from '../../components/TypingKeyboard';
import { optionLetter } from '../../components/keyboardGeometry';
import { isPressable } from '../../components/hotkeys';
import { hotkeyAction, isMac } from '../../hotkeys';
import { isLayoutSwitching, markTypingStarted } from '../../typingLanguageDefault';
import { funnelOnce } from './practiceFunnel';
import type { Engine } from './typingEngine';
import { FOCUS_CLASS } from './useFocusMode';
import type { LessonPause } from './useLessonPause';

/** a started lesson pauses when no key is pressed for this long */
const IDLE_PAUSE_MS = 30_000;

/** the person walks over the page with Tab: until the next click or typed character */
let walking = false;
const stopWalking = () => {
    walking = false;
};
/** shown to the person: a hidden window (one a browser extension keeps in the page) takes no keys */
const isShown = (box: Element): boolean => {
    const { width, height } = box.getBoundingClientRect();
    return width > 0 && height > 0 && getComputedStyle(box).visibility !== 'hidden' && box.checkVisibility?.({ checkOpacity: true, opacityProperty: true }) !== false;
};
/** a window over the lesson: not the one that holds it (over TypeWorld), nor its own report */
const windowOverLesson = (): boolean =>
    [...document.querySelectorAll('dialog[open], [aria-modal="true"]')].some((box) => !box.querySelector('.typing-game') && !box.closest('.typing-game') && isShown(box));
/**
 * Enter chosen as a shortcut still ends a pause and presses the button a person has moved to with Tab. A button that
 * only kept the focus after a click of the mouse does not count (nor does :focus-visible, true after any key): the shortcut would seem dead.
 */
const enterIsTaken = (ev: KeyboardEvent, paused: boolean): boolean =>
    ev.key === 'Enter' && (paused || (walking && isPressable(ev.target)));

/** a letter of another alphabet is not an error, only a reminder to switch the keyboard layout */
const isForeignLetter = (key: string, lang: TypingLanguage): boolean => /\p{L}/u.test(key) && !TYPING_PROFILES[lang].script.test(key);

/** watches for the person leaving: a hidden tab, or a while without a key or any use of the page; `stop` ends the watch */
function watchLeaving(pauseNow: () => void, dropInterval: () => void, isWaiting: () => boolean) {
    // the window losing focus (the developer tools, another window) only drops the running interval; a hidden tab pauses
    const onHide = () => {
        if (document.visibilityState === 'hidden') pauseNow();
    };
    // no key and no use of the page (mouse, wheel, zoom, resizing) for a while: pause
    let lastKeyAt = Date.now();
    const onAnyKey = () => {
        lastKeyAt = Date.now();
    };
    const activity = ['pointermove', 'pointerdown', 'wheel', 'resize'] as const;
    for (const name of activity) window.addEventListener(name, onAnyKey, { passive: true });
    const idleTimer = window.setInterval(() => {
        if (!isWaiting() && Date.now() - lastKeyAt > IDLE_PAUSE_MS) pauseNow();
    }, 1000);
    window.addEventListener('keydown', onAnyKey, { capture: true });
    window.addEventListener('blur', dropInterval);
    document.addEventListener('visibilitychange', onHide);
    const stop = () => {
        window.clearInterval(idleTimer);
        for (const name of activity) window.removeEventListener(name, onAnyKey);
        window.removeEventListener('keydown', onAnyKey, { capture: true });
        window.removeEventListener('blur', dropInterval);
        document.removeEventListener('visibilitychange', onHide);
    };
    return { onAnyKey, stop };
}

export function useLessonKeys({
    plan,
    lang,
    text,
    test,
    offline,
    engine,
    finishing,
    pause,
    press,
    showLayoutNotice,
    setFocusMode,
    onToggleKeyboard,
    onRestart,
    onNewText,
    onLeave,
}: {
    plan: TypingKeysStartResponse;
    lang: TypingLanguage;
    text: string;
    test: boolean;
    offline: boolean;
    engine: RefObject<Engine>;
    finishing: RefObject<boolean>;
    pause: LessonPause;
    press: (key: string, time: TypingInputTime, shift: boolean) => void;
    /** a letter of another alphabet was typed */
    showLayoutNotice: () => void;
    setFocusMode: Dispatch<SetStateAction<boolean>>;
    /** the shortcuts: the drawn keyboard shown or hidden, the same text again, a new text */
    onToggleKeyboard: () => void;
    onRestart?: () => void;
    onNewText?: () => void;
    /** the lesson over TypeWorld: its window is closed */
    onLeave?: () => void;
}): void {
    const { pausedRef, setPaused, reportOpenRef, togglePause, resume, closeReport } = pause;
    const funnelStarted = useRef(false);
    useEffect(() => {
        clearDeadKeyInput();
    }, [plan.lessonId]);
    // the shortcut callbacks change on every render of the parent: read through refs, so the key listener is not set up again each time
    const restartRef = useRef(onRestart);
    const newTextRef = useRef(onNewText);
    const leaveRef = useRef(onLeave);
    leaveRef.current = onLeave;
    const toggleKeyboardRef = useRef(onToggleKeyboard);
    restartRef.current = onRestart;
    newTextRef.current = onNewText;
    toggleKeyboardRef.current = onToggleKeyboard;
    useEffect(() => {
        const onKey = (ev: KeyboardEvent) => {
            if (ev.key === 'Tab') walking = true;
            // an open window (an invitation) has the keys: nothing is typed or paused under it
            if (windowOverLesson()) return;
            // over TypeWorld the key that opened the lesson closes it: before the first letter or in a pause. While typing it is a letter like any
            // other (also when the text begins with it, in whichever case it comes: that is a wrong Shift, not a wish to leave). Esc stays the pause, as on the practice page
            if (leaveRef.current && !ev.repeat && !finishing.current && hotkeyAction('world', ev) === 'practice') {
                const { pos, errors } = engine.current;
                const begun = pos > 0 || errors > 0;
                if (pausedRef.current || (!begun && ev.key.toLowerCase() !== text[pos]?.toLowerCase())) {
                    ev.preventDefault();
                    ev.stopPropagation();
                    leaveRef.current();
                    return;
                }
            }
            // the shortcuts of the practice (hotkeys.ts); Esc is below, since it also closes the report and leaves the typing mode
            const action = hotkeyAction('practice', ev);
            if (action && ev.key !== 'Escape' && !enterIsTaken(ev, pausedRef.current)) {
                const field = (ev.target as Element | null)?.closest?.('input, textarea, select, [contenteditable="true"]');
                if (reportOpenRef.current || finishing.current || (field && !field.classList.contains('keys-touch-input'))) return;
                ev.preventDefault();
                if (ev.repeat) return;
                if (action === 'restart') restartRef.current?.();
                else if (action === 'newText') newTextRef.current?.();
                else if (action === 'keyboard') toggleKeyboardRef.current();
                else if (action === 'pause') {
                    if (!test) togglePause(); // a test has no pause: its time runs from the first key to the last
                } else if (!isTouchDevice()) setFocusMode((on) => !on);
                return;
            }
            const altGraph = ev.getModifierState('AltGraph');
            const expected = text[engine.current.pos] ?? null;
            const modified = altGraph || ev.altKey;
            const ownLetter = optionLetter(ev.key, ev.altKey, pausedRef.current, lang, isMac);
            if (ev.metaKey || ev.isComposing || (ev.ctrlKey && !altGraph) || (modified && !ownLetter && !typedWithModifier(ev.key, expected, altGraph, lang))) return;
            if (reportOpenRef.current) {
                if (ev.key === 'Escape') {
                    ev.preventDefault();
                    closeReport();
                }
                return;
            }
            if (ev.key === 'Escape') {
                ev.preventDefault();
                if (ev.repeat) return;
                // the text opened to the whole screen: Esc leaves that mode (a pause would only hide it); in the normal page it pauses
                if (document.body.classList.contains(FOCUS_CLASS) && !pausedRef.current) setFocusMode(false);
                // a paused lesson goes on with Esc whatever key pauses it, as the text over it says
                else if (!test && (action === 'pause' || pausedRef.current)) togglePause();
                return;
            }
            if (ev.key === 'Enter' && pausedRef.current) {
                ev.preventDefault();
                if (!ev.repeat) resume();
                return;
            }
            if (ev.key === 'Backspace') {
                ev.preventDefault();
                return;
            } // a wrong key is never accepted: nothing to delete
            // an accent, or a mark that some layouts compose (^, ~, ` and the quotes)
            if (ev.key === 'Dead' && takesDeadKey(expected, lang)) {
                focusDeadKeyInput();
                return;
            }
            if (ev.key.length !== 1) return;
            ev.preventDefault();
            ev.stopPropagation();
            if (ev.repeat) return;
            clearDeadKeyInput();
            stopWalking();
            type(ev.key, typingInputTime(ev.timeStamp), ev.shiftKey);
        };
        /** the letter just typed in place of one the board does not have */
        let afterStandIn: string | null = null;
        // one typed character, from a key or from the on-screen keyboard of a phone
        const type = (char: string, time: TypingInputTime, shift = false) => {
            leaving.onAnyKey();
            noticeKeyboard();
            if (reportOpenRef.current || finishing.current || (!test && isLayoutSwitching())) return;
            if (!test && !pausedRef.current && !funnelStarted.current) {
                funnelStarted.current = true;
                markTypingStarted();
                if (!offline && plan.lessonNumber <= 2 && funnelOnce(plan.lessonId, 'started'))
                    trackPracticeFunnel(plan.lessonNumber === 2 ? 'practice_second_started' : 'practice_typing_started');
            }
            if (isForeignLetter(char, lang)) {
                showLayoutNotice();
                return;
            }
            if (pausedRef.current) return;
            const typed = char.normalize('NFC');
            const expected = text[engine.current.pos];
            // a phone may send the accent first and the whole letter after it
            if (isAccentOf(typed, expected)) return;
            // the Swiss write ss for ß: its first s types the letter, the second one belongs to it too (before another s, as in Großstadt, the third)
            if (afterStandIn && typed.toLowerCase() === afterStandIn) {
                if (expected?.toLowerCase() !== afterStandIn) {
                    afterStandIn = null;
                    return;
                }
            } else afterStandIn = null;
            const standIn = expected ? resolveLayout(lang, readKeyboardLayout(lang)).layout.standIn?.[expected] : undefined;
            if (standIn && typed.toLowerCase() === standIn) afterStandIn = standIn;
            // a mark the drawn layout has no key for (№ on the phonetic Russian one): any other mark passes, so the lesson never stops at it
            press(expected && isMark(expected) && isMark(typed) && !keyFor(expected, lang) ? expected : typed, time, shift);
        };
        setTouchHandler(type);
        // before the first key of the lesson no time runs, so leaving the window does not need a pause
        const pauseNow = () => {
            engine.current.lastKeyTime = null;
            if (test) return; // a test does not pause: its time runs on anyway
            if (engine.current.charsTyped === 0 || pausedRef.current) return;
            pausedRef.current = true;
            setPaused(true);
        };
        const leaving = watchLeaving(
            pauseNow,
            () => {
                engine.current.lastKeyTime = null;
            },
            () => reportOpenRef.current || finishing.current,
        );
        window.addEventListener('keydown', onKey, { capture: true });
        window.addEventListener('pointerdown', stopWalking, { capture: true });
        return () => {
            setTouchHandler(null);
            leaving.stop();
            window.removeEventListener('keydown', onKey, { capture: true });
            window.removeEventListener('pointerdown', stopWalking, { capture: true });
        };
    }, [press, togglePause, resume, showLayoutNotice, closeReport, lang, test, text]);
}
