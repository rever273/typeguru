type Cell = { x: number; y: number; z: number; rot: number };
export type Portal = { x: number; z: number; width: number; height: number };

/** Only the bottom left block draws each rectangle. Opposite turns share the same plane. */
export function portalRects<T extends Cell>(blocks: T[]): Map<T, Portal> {
  const result = new Map<T, Portal>();
  const across = (b: T) => b.rot % 2 ? b.z : b.x;
  const key = (b: T, u: number, y: number) => b.rot % 2 ? "z:" + b.x + ":" + u + ":" + y : "x:" + b.z + ":" + u + ":" + y;
  const free = new Set(blocks.map(b => key(b, across(b), b.y)));
  for (const b of [...blocks].sort((a, b) => a.y - b.y || across(a) - across(b))) {
    const u = across(b);
    const at = (i: number, j: number) => key(b, u + i, b.y + j);
    if (!free.has(at(0, 0))) continue;
    let width = 1, height = 1;
    if (free.has(at(0, 1))) {
      while (free.has(at(width, 0)) && free.has(at(width, 1))) width++;
      if (width > 1) {
        height = 2;
        rows: for (;;) {
          for (let i = 0; i < width; i++) if (!free.has(at(i, height))) break rows;
          height++;
        }
      }
    }
    for (let j = 0; j < height; j++)
      for (let i = 0; i < width; i++) free.delete(at(i, j));
    const offset = (width - 1) / 2;
    result.set(b, { x: b.x + (b.rot % 2 ? 0 : offset), z: b.z + (b.rot % 2 ? offset : 0), width, height });
  }
  return result;
}
