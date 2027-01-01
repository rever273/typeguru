/**
 * Typing with the on-screen keyboard of a phone. A page gets no usable key events from it, only changes of a focused field, so an invisible
 * field takes the keyboard and hands every appended character to the lesson on screen. The field lives outside the lesson, so the keyboard
 * stays open when the next lesson comes. Nothing typed is kept.
 */
import { isAccentOf } from "./keyboardGeometry";
import { useEffect, useRef } from "react";
import { matches, TOUCH_QUERY } from "./phone";

const FIELD_ID = "keys-touch-input";
/** more at once is a paste, a word suggestion or swipe typing, not typing */
const MOST_PER_CHANGE = 2;

export interface TypingInputTime {
  at: number;
  fromEvent: boolean;
}

export function typingInputTime(timeStamp: number): TypingInputTime {
  const now = performance.now();
  // Older browsers can supply an epoch timestamp. Convert it to the performance clock.
  const at = timeStamp >= performance.timeOrigin ? timeStamp - performance.timeOrigin : timeStamp;
  return at > 0 && at <= now ? { at, fromEvent: true } : { at: now, fromEvent: false };
}

type Handler = (char: string, time: TypingInputTime) => void;
let handler: Handler | null = null;
let deadKeyPending = false;
export const setTouchHandler = (next: Handler | null): void => {
  handler = next;
};

export const isTouchDevice = (): boolean => matches(TOUCH_QUERY);
export const focusTouchInput = (): void => document.getElementById(FIELD_ID)?.focus({ preventScroll: true });
export const focusDeadKeyInput = (): void => {
  deadKeyPending = true;
  focusTouchInput();
};
export const clearDeadKeyInput = (): void => { deadKeyPending = false; };

/**
 * What a change of the field added at its end; a rewrite of earlier characters (auto-correction) adds nothing for them. An accent put on the last
 * letter, or a letter put under an accent (´ then á, a then ã), is a new character.
 */
export function appended(earlier: string, later: string): string {
  const before = earlier.normalize("NFC"), after = later.normalize("NFC");
  const old = before.at(-1), now = after.at(-1);
  if (old && now && before.length === after.length && old !== now && before.slice(0, -1) === after.slice(0, -1)) {
    const parts = now.normalize("NFD");
    if (parts.length > 1 && (parts[0] === old || isAccentOf(old, now))) return now;
  }
  let same = 0;
  while (same < before.length && same < after.length && before[same] === after[same]) same++;
  return after.slice(Math.max(same, Math.min(before.length, after.length)));
}

/** keeps the current letter in sight: in the box of a long text on a phone, and in the part of the screen the on-screen keyboard leaves visible */
export function keepCursorVisible(): void {
  const letter = document.querySelector<HTMLElement>(".keys-char.cursor");
  const box = letter?.closest<HTMLElement>(".keys-text");
  // only a phone gives the box a limited height: there the line being typed stays the second one from the top
  if (letter && box && box.scrollHeight - box.clientHeight > 1) {
    const line = letter.getBoundingClientRect();
    const top = line.top - box.getBoundingClientRect().top;
    if (top < 0 || top > line.height * 2.2) box.scrollTop += top - line.height * 1.6;
  }
  // focus mode on a computer: the page is exactly the window and does not scroll by itself, so a long text is moved inside it
  const page = document.querySelector<HTMLElement>("body.typing-focus:has(.keys-game) .app");
  if (letter && page) {
    const { top, bottom } = letter.getBoundingClientRect();
    if (top < 8 || bottom > window.innerHeight - 24) page.scrollTop += top - window.innerHeight * 0.35;
    return;
  }
  if (document.activeElement?.id !== FIELD_ID) return;
  const cursor = document.querySelector(".keys-char.cursor")?.getBoundingClientRect();
  const view = window.visualViewport;
  if (!cursor || !view) return;
  const top = view.offsetTop;
  if (cursor.top < top + 8 || cursor.bottom > top + view.height - 24) window.scrollBy({ top: cursor.top - (top + view.height * 0.35) });
}

export function TouchInput({ label }: { label: string }) {
  const last = useRef("");
  const desktopCommit = useRef(false);
  useEffect(() => clearDeadKeyInput, []);
  const accept = (added: string, stamp: number) => {
    const chars = [...added.normalize("NFC")];
    if (!chars.length || chars.length > MOST_PER_CHANGE) return;
    const time = typingInputTime(stamp);
    for (const char of chars) handler?.(char === "\u00a0" ? " " : char, time);
  };
  return (
    <input
      id={FIELD_ID}
      className="keys-touch-input ym-disable-keys"
      type="text"
      aria-label={label}
      autoComplete="off"
      autoCorrect="off"
      autoCapitalize="none"
      spellCheck={false}
      onFocus={() => window.setTimeout(keepCursorVisible, 350)}
      onBlur={clearDeadKeyInput}
      onPaste={(event) => event.preventDefault()}
      onDrop={(event) => event.preventDefault()}
      onCompositionEnd={(event) => {
        if (!deadKeyPending) return;
        deadKeyPending = false;
        desktopCommit.current = true;
        last.current = event.currentTarget.value;
        accept(event.data ?? "", event.timeStamp);
      }}
      onChange={(event) => {
        const input = event.nativeEvent as InputEvent;
        // Only defer a physical dead key. Mobile keyboards may compose an entire word and send one letter at a time.
        if (deadKeyPending && input.isComposing) return;
        const field = event.currentTarget;
        const added = appended(last.current, field.value);
        last.current = field.value;
        const fromEdit = input.inputType === "insertFromPaste" || input.inputType === "insertFromDrop" || input.inputType === "insertReplacementText";
        const duplicate = desktopCommit.current && (input.inputType === "insertFromComposition" || input.inputType === "insertCompositionText");
        desktopCommit.current = false;
        deadKeyPending = false;
        if (!fromEdit && !duplicate) accept(added, event.timeStamp);
        // emptied between words only: emptying it while the keyboard composes a word would repeat letters
        if (field.value.endsWith(" ") || field.value.length > 40) {
          field.value = "";
          last.current = "";
        }
      }}
    />
  );
}
