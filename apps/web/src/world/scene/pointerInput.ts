/** The mouse or a finger over the map: where it rests, and which presses are clicks and not drags. */

interface PointerUse {
  hover(at: { x: number; y: number }): void;
  click(x: number, y: number, touch: boolean): void;
  leave(): void;
}

export class PointerInput {
  /** where the mouse is (null: not over the map, or a finger) */
  last: { x: number; y: number } | null = null;
  private down: { x: number; y: number; t: number; id: number; touch: boolean } | null = null;
  private hoverFrame = 0;

  /** `dragged`: the view is moving under a drag, nothing is hovered then */
  constructor(
    private readonly el: HTMLElement,
    private readonly use: PointerUse,
    private readonly dragged: () => boolean,
  ) {
    el.addEventListener("pointermove", this.onPointerMove);
    el.addEventListener("pointerdown", this.onPointerDown);
    el.addEventListener("pointerup", this.onPointerUp);
    el.addEventListener("pointerleave", this.onPointerLeave);
    el.addEventListener("contextmenu", this.onContextMenu);
  }

  private onPointerMove = (e: PointerEvent): void => {
    // a finger has no hover: it leaves no pointer behind (a finger's pan would otherwise name the block under it where it lifted);
    // a tap still goes through onClick
    if (e.pointerType === "touch") {
      this.last = null;
      return;
    }
    this.last = { x: e.clientX, y: e.clientY };
    if (this.hoverFrame) return;
    this.hoverFrame = requestAnimationFrame(() => {
      this.hoverFrame = 0;
      if (!this.last || this.dragged()) return;
      this.use.hover(this.last);
    });
  };
  private onPointerDown = (e: PointerEvent): void => {
    if (e.pointerType === "touch") this.last = null;
    // only the main button clicks; the others turn and move the view
    this.down = e.pointerType === "mouse" && e.button !== 0 ? null : { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId, touch: e.pointerType !== "mouse" };
  };
  private onPointerUp = (e: PointerEvent): void => {
    const d = this.down;
    this.down = null;
    // a click, not a drag: the pointer stayed within a few pixels and was not held long
    if (!d || d.id !== e.pointerId || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6 || performance.now() - d.t > 700) return;
    this.use.click(e.clientX, e.clientY, d.touch);
  };
  private onPointerLeave = (e: PointerEvent): void => {
    this.last = null;
    // a finger "leaves" right after every tap: that must not take away what the tap has just shown
    if (e.pointerType !== "touch") this.use.leave();
  };
  private onContextMenu = (e: Event): void => e.preventDefault();

  dispose(): void {
    cancelAnimationFrame(this.hoverFrame);
    const el = this.el;
    el.removeEventListener("pointermove", this.onPointerMove);
    el.removeEventListener("pointerdown", this.onPointerDown);
    el.removeEventListener("pointerup", this.onPointerUp);
    el.removeEventListener("pointerleave", this.onPointerLeave);
    el.removeEventListener("contextmenu", this.onContextMenu);
  }
}
