import { useRef, type MouseEvent, type PointerEvent } from "react";

/** the empty place round a window: its backdrop element, or for a `<dialog>` a point outside its box (its own backdrop answers as the dialog) */
function isOutside(e: MouseEvent<HTMLElement>): boolean {
  const el = e.currentTarget;
  if (e.target !== el) return false;
  const box = el.getBoundingClientRect();
  // the scrollbar of a backdrop belongs to the window
  if (!(el instanceof HTMLDialogElement)) return e.clientX < box.left + el.clientLeft + el.clientWidth;
  return e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom;
}

/**
 * Closes a window by a click beside it: spread over its `<dialog>` or its backdrop. The press must begin there too: text selected in the
 * window with the button let go outside closes nothing.
 */
export function useOutsideClose(close: () => void) {
  const pressed = useRef(false);
  return {
    onPointerDown: (e: PointerEvent<HTMLElement>) => { pressed.current = isOutside(e); },
    onClick: (e: MouseEvent<HTMLElement>) => {
      const began = pressed.current;
      pressed.current = false;
      if (began && isOutside(e)) close();
    },
  };
}
