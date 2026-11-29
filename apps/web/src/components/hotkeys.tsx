import { useEffect, useRef } from "react";

/** true while the keys should type text: an editable field. A read-only field is not one. */
export function isTextField(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  if (t.isContentEditable) return true;
  if (t instanceof HTMLTextAreaElement) return !t.readOnly;
  if (t instanceof HTMLSelectElement) return true;
  if (t instanceof HTMLInputElement) return !["checkbox", "radio", "button", "submit", "range", "reset"].includes(t.type) && !t.readOnly;
  return false;
}

/** a focused button or link already reacts to Enter by itself */
export const isPressable = (t: EventTarget | null): boolean => t instanceof HTMLElement && t.closest("button, a, summary, [role=button]") !== null;

/** keydown/keyup listeners that always see the latest render's values, attached once */
export function useKeys(onDown: (e: KeyboardEvent) => void, onUp?: (e: KeyboardEvent) => void, onBlur?: () => void): void {
  const down = useRef(onDown);
  const up = useRef(onUp);
  const blur = useRef(onBlur);
  down.current = onDown;
  up.current = onUp;
  blur.current = onBlur;
  useEffect(() => {
    const d = (e: KeyboardEvent) => down.current(e);
    const u = (e: KeyboardEvent) => up.current?.(e);
    const b = () => blur.current?.();
    window.addEventListener("keydown", d);
    window.addEventListener("keyup", u);
    window.addEventListener("blur", b);
    return () => {
      window.removeEventListener("keydown", d);
      window.removeEventListener("keyup", u);
      window.removeEventListener("blur", b);
    };
  }, []);
}

/**
 * The final statistics window of a lesson: Enter does what its main "continue" button does. It is ignored while a button, link or
 * text field has the focus (that element reacts to Enter itself), on a held key, and for a moment after the window opens, so the
 * Enter that closed the last lesson cannot skip the statistics unseen. `action` null = the window is not on screen.
 */
export const RESULT_ENTER_GRACE_MS = 500;
export function useEnterContinue(action: (() => void) | null): void {
  const shownAt = useRef(0);
  const was = useRef(false);
  if (action && !was.current) shownAt.current = Date.now();
  was.current = action !== null;
  useKeys((e) => {
    if (!action || e.key !== "Enter" || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.isComposing) return;
    if (isTextField(e.target) || isPressable(e.target) || Date.now() - shownAt.current < RESULT_ENTER_GRACE_MS) return;
    e.preventDefault();
    action();
  });
}

/** the function key of the practice screen: F2 pauses and resumes */
export const HOTKEYS = { pause: "F2" } as const;
