/** The shortcuts of the main menu: they open its pages from everywhere, and while Alt is held the menu shows its keys. */
import { useEffect, useRef, useState } from "react";
import { hotkeyAction, isMac, type HotkeyAction } from "../hotkeys";
import { isTextField } from "./hotkeys";

/**
 * Calls `open` with the page of a pressed shortcut; true while Alt is held alone. The listener is the last one to see a key: a lesson takes the
 * marks its text asks for first (Option+S is ß on a Mac), and the window where shortcuts are chosen keeps the keys to itself.
 */
export function useMenuKeys(open: (page: HotkeyAction<"menu">) => void): boolean {
  const [held, setHeld] = useState(false);
  const latest = useRef(open);
  latest.current = open;
  useEffect(() => {
    /** Alt went down and nothing else has happened since */
    let alone = false;
    const end = () => { alone = false; setHeld(false); };
    const down = (e: KeyboardEvent) => {
      if (e.key === "Alt") {
        if (e.repeat) return;
        alone = !e.ctrlKey && !e.shiftKey && !e.metaKey;
        setHeld(alone);
        return;
      }
      end();
      if (e.defaultPrevented) return;
      const page = hotkeyAction("menu", e);
      // Option with a letter types a mark on a Mac
      if (!page || (isMac && e.altKey && isTextField(e.target))) return;
      e.preventDefault();
      if (!e.repeat) latest.current(page);
    };
    const up = (e: KeyboardEvent) => {
      if (e.key !== "Alt") return;
      // Alt alone moves the focus to the menu of the browser: after a look at the keys the next letter must still reach the page
      if (alone) e.preventDefault();
      end();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", end);
    window.addEventListener("pointerdown", end, true);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", end);
      window.removeEventListener("pointerdown", end, true);
    };
  }, []);
  return held;
}
