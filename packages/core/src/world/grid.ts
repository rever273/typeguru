/** The numbers of TypeWorld (D126) and its cells: the limits and prices' factors, chunks and the keys of cells. */

export const WORLD_GUEST_BUILD_LIMIT = 15; // Also enforced by migration 0044.

export const WORLD = {
  /** cells per chunk side */
  chunk: 16,
  /** highest level a block may be built at (0 = the foundation level; D129: 25 above the ground, no endless pillars; D165: 60, enough for a tall tower) */
  maxY: 60,
  /** the safe horizontal bound (float32 precision in the renderer; land is contiguous from (0,0), so it is never reached in practice) */
  maxXZ: 100_000,
  /** destroying somebody else's block costs this many times the build price */
  destroyFactor: 3,
  /** destroying one's OWN block costs the build price divided by this, rounded up (D140); no daily limit applies to it */
  ownDestroyDivisor: 2,
  /** D148: one's own block removed within this time after its build is taken back as an undo: free, its price returned */
  freeRemovalMs: 60_000,
  /** D148: the server's extra allowance on top of freeRemovalMs (the page sends a removal 5 s after the click, plus the network) */
  freeRemovalGraceMs: 15_000,
  /** D151: removing somebody else's block that was added onto one's own building costs this many times the build price (no daily limit) */
  restoreFactor: 1,
  /** D151: a block put onto somebody else's building (on top of their block, or wall decor on their wall) costs this many times its price */
  onForeignFactor: 2,
} as const;

/** floor division into chunk coordinates (correct for negative cells) */
export const chunkOf = (n: number): number => Math.floor(n / WORLD.chunk);
export const cellKey = (x: number, y: number, z: number): string => `${x},${y},${z}`;
export const chunkKey = (cx: number, cz: number): string => `${cx}:${cz}`;

/** the four side neighbours of a cell */
export const SIDES4 = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
