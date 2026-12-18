import type { WorldSignTexts } from "@typeguru/contracts";

/** the engine side the loader needs (WorldEngine) */
export interface SignBoards {
  nameBoardIds(): number[];
  setSignTexts(texts: ReadonlyMap<number, string>): void;
}

/** boards per request (the Worker's SIGN_TEXTS_PER_REQUEST) */
const PER_REQUEST = 60;
/** a new board waits this long, so a chunk that loads many boards asks once */
const SETTLE_MS = 400;
/** the texts of the boards in view are asked again this often while the page is visible (somebody else may have written one) */
const REFRESH_MS = 300_000;

/**
 * D196: keeps the texts of the loaded name boards. A board is asked for once when it appears; all loaded boards are asked again every
 * REFRESH_MS while the page is visible; the page's own writes go in at once.
 */
export class SignTextLoader {
  private readonly texts = new Map<number, string>();
  private readonly asked = new Set<number>();
  private settle: ReturnType<typeof setTimeout> | null = null;
  private refresh: ReturnType<typeof setInterval> | null = null;
  private stopped = false;

  constructor(
    private readonly boards: SignBoards,
    private readonly fetchTexts: (ids: readonly number[]) => Promise<WorldSignTexts>,
  ) {}

  start(): void {
    this.refresh = setInterval(() => {
      if (typeof document === "undefined" || !document.hidden) void this.load(true);
    }, REFRESH_MS);
  }

  /** a board appeared, went or changed its id */
  boardsChanged(): void {
    if (this.settle || this.stopped) return;
    this.settle = setTimeout(() => {
      this.settle = null;
      void this.load(false);
    }, SETTLE_MS);
  }

  /** the page wrote or erased a board's text */
  set(id: number, text: string | null): void {
    if (text) this.texts.set(id, text);
    else this.texts.delete(id);
    this.asked.add(id);
    this.push();
  }

  async load(all: boolean): Promise<void> {
    const ids = this.boards.nameBoardIds().filter((id) => all || !this.asked.has(id));
    for (let i = 0; i < ids.length && !this.stopped; i += PER_REQUEST) {
      const part = ids.slice(i, i + PER_REQUEST);
      for (const id of part) this.asked.add(id);
      try {
        const { signs } = await this.fetchTexts(part);
        if (this.stopped) return;
        const found = new Map(signs);
        for (const id of part) {
          const text = found.get(id);
          if (text) this.texts.set(id, text);
          else this.texts.delete(id);
        }
        this.push();
      } catch {
        // asked again with the next new board or refresh
        for (const id of part) this.asked.delete(id);
        return;
      }
    }
  }

  private push(): void {
    if (!this.stopped) this.boards.setSignTexts(new Map(this.texts));
  }

  stop(): void {
    this.stopped = true;
    if (this.settle) clearTimeout(this.settle);
    if (this.refresh) clearInterval(this.refresh);
  }
}
