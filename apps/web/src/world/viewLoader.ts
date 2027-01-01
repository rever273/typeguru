/**
 * 2026-12-23: when the map of a view is asked for. While the view moves (a wheel turned on and on), a few times a second instead of only once it
 * stands still; and when it has stood still for a while, the ground one step farther out, so zooming out mostly finds it there.
 */
type Chunks = Array<[number, number]>;
/** the pause between two requests of a moving view */
const EVERY_MS = 250;
/** a view that has not moved for this long stands still */
const STILL_MS = 250;
/** and for this long is at rest: what lies around it is read ahead */
const REST_MS = 500;
/**
 * ground that did not come is let alone for 15 s (sync.ts): then it is asked for again, though the view may not move any more. While it keeps
 * failing the pause doubles up to about two minutes, and a hidden page does not ask
 */
const RETRY_MS = 15_500;
const RETRY_MAX_MS = 124_000;
/** requests of a moving view under way at once: a slow network gets no pile of them (the last place is asked for in any case) */
const AT_ONCE = 2;

export class ViewLoader {
  private tick: ReturnType<typeof setTimeout> | null = null;
  private quiet: ReturnType<typeof setTimeout> | null = null;
  private rest: ReturnType<typeof setTimeout> | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private pause = RETRY_MS;
  private running = 0;
  private again = false;
  private stopped = false;

  constructor(
    private readonly to: {
      /** the chunks of the view now */
      view(): Chunks;
      /** loads them; false (or an error): some did not come */
      load(chunks: Chunks): Promise<unknown>;
      /** the view and what to read ahead round it; null: nothing (a small device, data being saved, too much loaded already) */
      ahead(): Chunks | null;
      /** the view stands still */
      still(): void;
      /** something was loaded */
      loaded(): void;
    },
  ) {}

  /** the view moved (or its chunks are wanted again) */
  moved(): void {
    this.pause = RETRY_MS;
    this.wake();
  }

  private wake(): void {
    if (this.stopped) return;
    if (this.quiet) clearTimeout(this.quiet);
    if (this.rest) clearTimeout(this.rest);
    this.quiet = setTimeout(() => this.to.still(), STILL_MS);
    this.rest = setTimeout(this.atRest, REST_MS);
    this.tick ??= setTimeout(this.ask, EVERY_MS);
  }

  private ask = (): void => {
    this.tick = null;
    if (this.running >= AT_ONCE) {
      this.again = true;
      return;
    }
    void this.run(this.to.view());
  };

  private async run(chunks: Chunks): Promise<void> {
    this.running++;
    let whole = false;
    try {
      whole = (await this.to.load(chunks)) !== false;
      if (!this.stopped) this.to.loaded();
    } catch {
      // what came is drawn
    }
    this.running--;
    if (whole) this.pause = RETRY_MS;
    else if (!this.stopped) {
      // counted from the latest failure: what failed after the first one is still left alone when the first one's pause is over
      if (this.retry) clearTimeout(this.retry);
      this.retry = setTimeout(this.askAgain, this.pause);
    }
    if (this.again && !this.stopped) {
      this.again = false;
      this.ask();
    }
  }

  private askAgain = (): void => {
    this.retry = null;
    if (typeof document !== "undefined" && document.hidden) return document.addEventListener("visibilitychange", this.onShown);
    this.pause = Math.min(this.pause * 2, RETRY_MAX_MS);
    this.wake();
  };

  private onShown = (): void => {
    if (document.hidden) return;
    document.removeEventListener("visibilitychange", this.onShown);
    this.askAgain();
  };

  private atRest = (): void => {
    this.rest = null;
    // what is on the screen comes first: while it is being loaded, wait
    if (this.running > 0) {
      this.rest = setTimeout(this.atRest, REST_MS);
      return;
    }
    const ahead = this.to.ahead();
    if (ahead?.length) void this.run(ahead);
  };

  stop(): void {
    this.stopped = true;
    if (typeof document !== "undefined") document.removeEventListener("visibilitychange", this.onShown);
    for (const timer of [this.tick, this.quiet, this.rest, this.retry]) if (timer) clearTimeout(timer);
  }
}
