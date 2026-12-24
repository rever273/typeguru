import { cellKey, FLOOR_HEIGHT, restsOnFloor } from "@typeguru/core";

type Piece = { x: number; y: number; z: number; type: string };
type TypeAt = (x: number, y: number, z: number) => string | null | undefined;

/**
 * How far below its cell a piece of a plan is drawn: furniture on a floor tile rests on the tile's top, exactly as the block will when it is
 * built (D162). The tile is looked for in the pieces drawn, then in the whole plan (`wants`: one layer may be drawn alone), then in the world.
 */
export function planDrop(blocks: ReadonlyArray<Piece>, world: TypeAt, wants?: TypeAt): (b: Piece) => number {
  const drawn = new Map(blocks.map((b) => [cellKey(b.x, b.y, b.z), b.type]));
  return (b) => {
    const [x, y, z] = [b.x, b.y - 1, b.z];
    const under = drawn.get(cellKey(x, y, z)) ?? wants?.(x, y, z) ?? world(x, y, z);
    return restsOnFloor(b.type, under ?? undefined) ? FLOOR_HEIGHT - 1 : 0;
  };
}
