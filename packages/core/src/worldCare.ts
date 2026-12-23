import { blockType, isWallDecor, type BlockCategory } from "./world.js";

/**
 * D226: how the shared world looks after itself. Every number of the rules about removing somebody else's blocks, abandoned buildings,
 * newcomers' land and guests' blocks is here, so the balance is changed in one place. The Worker decides; the page only words the refusals.
 */
export const CARE = {
  /** a block above the ground is part of a building when at least this many blocks of the same author stand within 2 cells of it (5×5×5) */
  solidNear: 12,
  /** ... and its author is a builder, or the block has stood this long (a newcomer's fresh heap is not a building yet) */
  matureDays: 3,
  /** a builder: this many hand-placed blocks still standing after matureDays */
  builderBlocks: 50,
  /** somebody else's blocks a person may remove in 24 hours: loose ones, and ones that are part of a building */
  newcomer: { loose: 5, solid: 1 },
  builder: { loose: 15, solid: 5 },
  /** a building is open for others to finish when its author neither practised nor built for this long; sooner for an author of a few blocks */
  abandonedDays: 7,
  abandonedSmallDays: 3,
  smallAuthor: 30,
  /** in an open building every block a person placed near by in the last 24 hours lets them remove one more, up to this many */
  bonusReach: 8,
  bonusMax: 100,
  /** land on top of land opens after this many blocks placed */
  landUntil: 50,
  /** a guest's loose blocks go after this long */
  guestDays: 7,
  /** removed blocks can be put back for this long */
  restoreDays: 30,
  /** this many authors who put their buildings back pause the remover's right to remove other people's blocks, until an administrator allows it */
  complaints: 2,
} as const;

export const removalAllowance = (matureBlocks: number): { loose: number; solid: number } => (matureBlocks >= CARE.builderBlocks ? CARE.builder : CARE.newcomer);

/**
 * is a block part of a building, given what stands round it? `near`: blocks of the same author within 2 cells, above the ground.
 * A block of the ground never is (it is common land), nor one of an author who left (`open`).
 */
export const isSolid = (b: { y: number; near: number; ageMs: number; authorIsBuilder: boolean; open: boolean }): boolean =>
  b.y >= 1 && !b.open && b.near >= CARE.solidNear && (b.authorIsBuilder || b.ageMs >= CARE.matureDays * 86_400_000);

/** has the author left the building? `blocks`: how many of their hand-placed blocks stand (counted up to smallAuthor + 1) */
export const isAbandoned = (a: { idleMs: number; blocks: number }): boolean => a.idleMs >= (a.blocks <= CARE.smallAuthor ? CARE.abandonedSmallDays : CARE.abandonedDays) * 86_400_000;

/** land put on top of land by somebody who placed only a few blocks: nearly always a bump in the grass left by mistake */
export const isLandBump = (typeId: string, y: number, placed: number): boolean => y >= 1 && !!blockType(typeId)?.terrain && placed < CARE.landUntil;

/**
 * what a piece is worth to the world on its own. Walls, planks, paint and heaps of land mean something only as part of a
 * building; a road, the shore, a tree, a bench or a rare piece is worth keeping wherever it stands.
 */
const PASSING: ReadonlySet<BlockCategory> = new Set<BlockCategory>(["stone", "wood", "construction", "colors", "architecture"]);
export const isPassing = (typeId: string, y: number): boolean => {
  const t = blockType(typeId);
  if (!t || y < 1 || t.letters || t.unlock || t.achievement || isWallDecor(typeId)) return false;
  return t.terrain || PASSING.has(t.cat);
};
