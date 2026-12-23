import { openingProgress } from "@typeguru/core";
import { useEffect, useState, type CSSProperties } from "react";

/** where the bar stood last in this tab: the next lesson's bar slides on from there (the lesson's view is mounted anew each time) */
let last: number | null = null;

/**
 * The bar along the foot of the next letter's tile: how near the letter is, from the forecast of lessons left alone (openingProgress). It slides
 * right as the letter comes nearer and back when it gets farther. The number of lessons stands beside it as text, so it is decoration.
 */
export function NextLetterBar({ lessons }: { lessons: number }) {
  const now = openingProgress(lessons);
  const [shown, setShown] = useState(last ?? now);
  useEffect(() => {
    last = now;
    const frame = requestAnimationFrame(() => setShown(now));
    return () => cancelAnimationFrame(frame);
  }, [now]);
  return <span className="kbar-next-bar" aria-hidden="true" data-testid="kbar-next-bar"><span style={{ "--open": shown.toFixed(3) } as CSSProperties} /></span>;
}
