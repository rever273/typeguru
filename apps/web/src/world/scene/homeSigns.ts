import type { Block, BlockMap } from "./blockMap";
import type { FinishedHome, HomeLife, LitHome } from "../homeLife";
import type { HomeResident, Walkers } from "../walkers";

/** a home in view as the plots data tells it */
export interface HomeInView {
  key: string;
  plot: readonly [number, number, number, number];
  status?: "building" | "completed";
  residents?: number;
  practisedAgo?: number;
  plaque?: { x: number; y: number; z: number };
  mailbox?: FinishedHome["finish"];
}

/** TG_013 stage 9: people at their homes and the signs of a lesson just finished; both come with the plots in view and change only with them */
export class HomeSigns {
  residents: readonly HomeResident[] = [];
  private lit: readonly LitHome[] = [];
  private homesSig = "";
  /** the finished homes whose mailboxes wear a finish; a mailbox inside one of them that arrives with a chunk, is built or is removed rescans them once */
  private finishes: FinishedHome[] = [];
  private finishRescan = false;
  private beautiful = false;
  private disposed = false;

  constructor(
    private readonly homeLife: HomeLife,
    private readonly walkers: Walkers,
    private readonly map: BlockMap,
    private readonly reducedMotion: boolean,
    private readonly redraw: () => void,
  ) {}

  set(homes: readonly HomeInView[]): void {
    const residents = homes.filter((h) => (h.residents ?? 0) > 0).map((h) => ({ key: h.key, plot: h.plot, pages: h.residents! }));
    const lit = homes.filter((h) => h.practisedAgo !== undefined).map((h) => ({ key: h.key, plot: h.plot, ago: h.practisedAgo!, plaque: h.plaque ? { x: h.plaque.x, y: h.plaque.y, z: h.plaque.z } : undefined }));
    const finishes = homes.filter((h) => h.mailbox).map((h) => ({ plot: h.plot, finish: h.mailbox! }));
    const houses = homes.filter((h) => h.status === "completed").map((h) => ({ key: h.key, plot: h.plot }));
    const sig = JSON.stringify([residents, lit, finishes, houses]);
    if (sig === this.homesSig) return;
    this.walkers.setHouses(houses);
    this.homesSig = sig;
    this.residents = residents;
    this.lit = lit;
    this.finishes = finishes;
    this.homeLife.setFinishes(finishes, this.map.blockAt);
    this.apply();
    this.redraw();
  }

  blockEdited(b: Block): void {
    if (b.type !== "mailbox" || this.finishRescan) return;
    if (!this.finishes.some(({ plot: p }) => b.x >= p[0] && b.x <= p[2] && b.z >= p[1] && b.z <= p[3])) return;
    this.finishRescan = true;
    queueMicrotask(() => {
      this.finishRescan = false;
      if (this.disposed) return;
      this.homeLife.setFinishes(this.finishes, this.map.blockAt);
      this.redraw();
    });
  }

  setLook(beautiful: boolean): void {
    this.beautiful = beautiful;
    if (this.lit.length) this.apply();
  }
  private apply(): void {
    this.homeLife.set(this.lit, this.map.blockAt, !this.reducedMotion, this.beautiful);
  }

  dispose(): void {
    this.disposed = true;
    this.homeLife.dispose();
  }
}
