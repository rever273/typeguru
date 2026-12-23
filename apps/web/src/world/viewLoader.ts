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
/** requests of a moving view under way at once: a slow network gets no pile of them (the last place is asked for in any case) */
const AT_ONCE = 2;

export class ViewLoader {
  private tick: ReturnType<typeof setTimeout> | null = null;
  private quiet: ReturnType<typeof setTimeout> | null = null;
  private rest: ReturnType<typeof setTimeout> | null = null;
  private running = 0;
  private again = false;
  private stopped = false;

  constructor(
    private readonly to: {
      /** the chunks of the view now */
      view(): Chunks;
      /** loads them */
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
    try {
      await this.to.load(chunks);
      if (!this.stopped) this.to.loaded();
    } catch {
      // the chunks that failed are asked for again after their pause (sync.ts)
    }
    this.running--;
    if (this.again && !this.stopped) {
      this.again = false;
      this.ask();
    }
  }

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
    for (const timer of [this.tick, this.quiet, this.rest]) if (timer) clearTimeout(timer);
  }
}
