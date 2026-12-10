import { blockType, wallBehind } from "@typeguru/core";

/**
 * D162: roof pieces and stairs turn their corners by themselves, the way they meet their neighbours (only how they are drawn: the block,
 * its type and turn stay as built). A piece rises towards its back (local -z, `wallBehind(rot)` in the world).
 * - Outer corner (a hip): the block behind it is the same shape rising across it, and the row does not go on beside it the other way.
 * - Inner corner (a valley): the block in front of it is the same shape rising across it, likewise.
 * `side` tells where the second slope rises in the piece's own frame: +1 towards local +x, -1 towards local -x.
 */
export interface Corner {
  kind: "outer" | "inner";
  side: 1 | -1;
}

export interface Placed {
  x: number;
  y: number;
  z: number;
  type: string;
  rot: number;
}

export const turnsCorners = (typeId: string | undefined): boolean => {
  const shape = blockType(typeId ?? "")?.shape;
  return shape === "roof" || shape === "stairs";
};

export function cornerOf(b: Placed, at: (x: number, y: number, z: number) => Placed | undefined): Corner | null {
  const shape = blockType(b.type)?.shape;
  if (shape !== "roof" && shape !== "stairs") return null;
  const same = (n: Placed | undefined): n is Placed => !!n && blockType(n.type)?.shape === shape;
  const [ax, az] = wallBehind(b.rot);
  // the other piece rises across this one: a quarter turn apart; which way is the side of the second slope
  const across = (n: Placed): 1 | -1 | 0 => {
    const d = (((n.rot - b.rot) % 4) + 4) % 4;
    return d === 1 ? -1 : d === 3 ? 1 : 0;
  };
  const back = at(b.x + ax, b.y, b.z + az);
  if (same(back)) {
    const side = across(back);
    const [bx, bz] = wallBehind(back.rot);
    const beyond = at(b.x - bx, b.y, b.z - bz);
    if (side && !(same(beyond) && beyond.rot === b.rot)) return { kind: "outer", side };
  }
  const front = at(b.x - ax, b.y, b.z - az);
  if (same(front)) {
    const side = across(front);
    const [cx, cz] = wallBehind(front.rot);
    const beyond = at(b.x + cx, b.y, b.z + cz);
    if (side && !(same(beyond) && beyond.rot === b.rot)) return { kind: "inner", side };
  }
  return null;
}
