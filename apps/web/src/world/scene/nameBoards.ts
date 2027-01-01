import type { Block, BlockMap } from "./blockMap";
import { SignLabels } from "../signLabels";
import { isPendingId } from "../sync";

/** D196: the name boards that are loaded, the texts known for them and their drawn writing (redrawn on the next frame when either changes). */
export class NameBoards {
  private readonly boards = new Set<Block>();
  private texts: ReadonlyMap<number, string> = new Map();
  private readonly labels = new SignLabels();
  readonly group = this.labels.group;
  private dirty = false;

  constructor(private readonly map: BlockMap) {}

  has(b: Block): boolean {
    return this.boards.has(b);
  }
  edit(b: Block, present: boolean): void {
    if (present) this.boards.add(b);
    else this.boards.delete(b);
    this.dirty = true;
  }
  /** the ids the server knows (an own build not yet confirmed has a temporary one, see isPendingId) */
  ids(): number[] {
    return [...this.boards].map((b) => b.id).filter((id) => !isPendingId(id));
  }
  setTexts(texts: ReadonlyMap<number, string>): void {
    this.texts = texts;
    this.dirty = true;
  }
  /** writes the boards nearest `centre`, when something changed */
  draw(centre: { x: number; z: number }): void {
    if (!this.dirty) return;
    this.dirty = false;
    const places = [...this.boards].map((b) => ({ id: b.id, x: b.x, y: b.y, z: b.z, rot: b.rot, drop: this.map.drop(b) }));
    this.labels.set(places, this.texts, centre);
  }

  dispose(): void {
    this.labels.dispose();
  }
}
