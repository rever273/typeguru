/** What a placement and a removal cost (D127, D140, D151). */
import type { BlockType } from "./blockTypes.js";
import { SIDES4, WORLD } from "./grid.js";
import { isWallDecor, wallBehind } from "./traits.js";

/** the points a placement costs (D191: a rare piece is paid with letters, plus 1 point: an action's price is always positive in D1) */
export const buildPrice = (t: BlockType): number => (t.letters ? 1 : t.cost);
/** `own`: the person who destroys is the one who built the block (a block of the starting island, or of a deleted account, is nobody's own) */
export const destroyPrice = (t: BlockType, own = false): number => (own ? Math.ceil(t.cost / WORLD.ownDestroyDivisor) : t.cost * WORLD.destroyFactor);

/** D151: a block next to a change as the person acting sees it: its id (= the time order of the builds) and whether that person built it */
export interface Neighbour {
  id: number;
  mine: boolean;
}
export type NeighbourAt = (x: number, y: number, z: number) => Neighbour | undefined;

/**
 * D151: what removing a block costs. One's own: half. Somebody else's block that was put onto one's own building later than it (on top of
 * one's block above the ground, wall decor on one's wall, or between two of one's blocks on the same level): the build price and no daily
 * limit, so a builder can clean up an unwanted addition. Any other block of somebody else (or of nobody): 3× and the daily limit.
 * The ground level (y = 0) is common land and never counts as anybody's building.
 */
export type RemovalKind = "own" | "restore" | "foreign";
export function removalKind(target: { id: number; x: number; y: number; z: number; type: string; rot: number }, mine: boolean, at: NeighbourAt): RemovalKind {
  if (mine) return "own";
  if (target.y < 1) return "foreign";
  const older = (n: Neighbour | undefined): boolean => !!n && n.mine && n.id < target.id;
  // wall decor hangs on its wall and only the wall says whose addition it is (a sign on a neighbour's wall above my pavement is theirs)
  if (isWallDecor(target.type)) {
    const [dx, dz] = wallBehind(target.rot);
    return older(at(target.x + dx, target.y, target.z + dz)) ? "restore" : "foreign";
  }
  if (target.y >= 2 && older(at(target.x, target.y - 1, target.z))) return "restore";
  let sides = 0;
  for (const [dx, dz] of SIDES4) if (older(at(target.x + dx, target.y, target.z + dz))) sides++;
  return sides >= 2 ? "restore" : "foreign";
}
/** the multiplier of the build price a removal costs (own: half, rounded up) */
export const REMOVAL_FACTOR: Readonly<Record<RemovalKind, number>> = { own: 1 / WORLD.ownDestroyDivisor, restore: WORLD.restoreFactor, foreign: WORLD.destroyFactor };
export const removalPrice = (t: BlockType, kind: RemovalKind): number => (kind === "own" ? Math.ceil(t.cost / WORLD.ownDestroyDivisor) : t.cost * REMOVAL_FACTOR[kind]);

/**
 * D151: a block put onto somebody else's building costs WORLD.onForeignFactor times its price: on top of their block above the ground, or
 * wall decor hung on their wall. Building on the common land, next to anything, or onto one's own blocks costs the plain price.
 */
export function buildFactor(typeId: string, x: number, y: number, z: number, rot: number, at: NeighbourAt): number {
  if (y < 1) return 1;
  const foreign = (n: Neighbour | undefined): boolean => !!n && !n.mine;
  if (isWallDecor(typeId)) {
    const [dx, dz] = wallBehind(rot);
    return foreign(at(x + dx, y, z + dz)) ? WORLD.onForeignFactor : 1;
  }
  return y >= 2 && foreign(at(x, y - 1, z)) ? WORLD.onForeignFactor : 1;
}
