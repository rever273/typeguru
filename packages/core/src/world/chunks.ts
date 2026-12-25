/** The compact form of a chunk on the wire (D128): about a third of plain tuples before compression. */
import { WORLD } from "./grid.js";

export interface PlacedBlock {
  id: number;
  x: number;
  y: number;
  z: number;
  type: string;
  rot: number;
}

/** types: the chunk's palette; data: 5 numbers per block, by id: id step from the previous one, x and z inside the chunk, y, palette index × 4 + turn */
export function packChunk(cx: number, cz: number, blocks: readonly PlacedBlock[]): { types: string[]; data: number[] } {
  const types: string[] = [];
  const index = new Map<string, number>();
  const data: number[] = [];
  let last = 0;
  for (const b of [...blocks].sort((p, q) => p.id - q.id)) {
    let t = index.get(b.type);
    if (t === undefined) {
      t = types.length;
      types.push(b.type);
      index.set(b.type, t);
    }
    data.push(b.id - last, b.x - cx * WORLD.chunk, b.y, b.z - cz * WORLD.chunk, t * 4 + b.rot);
    last = b.id;
  }
  return { types, data };
}

export function unpackChunk(cx: number, cz: number, types: readonly string[], data: readonly number[]): PlacedBlock[] {
  const out: PlacedBlock[] = [];
  let id = 0;
  for (let i = 0; i + 4 < data.length; i += 5) {
    id += data[i]!;
    const rt = data[i + 4]!;
    out.push({ id, x: cx * WORLD.chunk + data[i + 1]!, y: data[i + 2]!, z: cz * WORLD.chunk + data[i + 3]!, type: types[rt >> 2] ?? "", rot: rt & 3 });
  }
  return out;
}
