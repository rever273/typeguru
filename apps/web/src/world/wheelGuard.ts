/**
 * The wheel over the game area (the map and the block palette) never scrolls the page: a list inside it scrolls while it can, the map
 * zooms through its own handler, and the page moves only when the wheel turns outside the game area. CSS overscroll-behavior alone
 * is not enough: it does nothing on a box that has nothing to scroll (the categories row on a tall screen), so the page went down.
 */
const ZONE = '.world-stage, .world-palette';

/** Whether a scrollable box between the target and the zone (both included) can still move in the wheel's direction. */
function scrollsInside(target: Element, zone: Element, dy: number): boolean {
  for (let el: Element | null = target; el; el = el.parentElement) {
    if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) {
      if (dy < 0 ? el.scrollTop > 0 : el.scrollTop + el.clientHeight < el.scrollHeight - 1) return true;
    }
    if (el === zone) break;
  }
  return false;
}

/** Installs the guard for the world page; returns its removal. */
export function guardWorldWheel(): () => void {
  const onWheel = (event: WheelEvent) => {
    // pinch zoom of the browser and sideways scrolling stay with the browser
    if (event.ctrlKey || event.defaultPrevented || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    if (!(event.target instanceof Element)) return;
    // a select that steps with the wheel (a guide's layer) takes the wheel itself: nothing behind it scrolls
    if (event.target.closest('[data-wheel-step]')) return event.preventDefault();
    const zone = event.target.closest(ZONE);
    if (zone && !scrollsInside(event.target, zone, event.deltaY)) event.preventDefault();
  };
  window.addEventListener('wheel', onWheel, { passive: false });
  return () => window.removeEventListener('wheel', onWheel);
}

/** The wheel over a layer select moves one layer down the list (wheel down) or up it, stopping at the ends. */
export function wheelLayer(deltaY: number, layers: readonly number[], current: number | null | undefined, set: (layer: number) => void): void {
  if (!deltaY || layers.length === 0) return;
  const at = current == null ? -1 : layers.indexOf(current);
  const next = Math.min(layers.length - 1, Math.max(0, at + (deltaY > 0 ? 1 : -1)));
  if (layers[next] !== current) set(layers[next]!);
}
