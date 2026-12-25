import { ApiError } from "../errors.js";

/** The refusals of TypeWorld: the codes the trigger of world_actions raises and the rules of the map checked before it, with their statuses and texts. */

/** the codes the trigger raises, and their HTTP status */
const RULE_STATUS: Record<string, 403 | 409 | 422 | 429> = {
  GUEST_BUILD_LIMIT: 403,
  GUEST_FOREIGN_DESTROY: 403,
  WORLD_OWNER_INACTIVE: 409,
  WORLD_READ_ONLY: 403,
  WORLD_DESTROY_OFF: 403,
  WORLD_BLOCKED: 403,
  WORLD_RATE_LIMITED: 429,
  NOT_ENOUGH_POINTS: 409,
  CELL_OCCUPIED: 409,
  FIRST_BLOCK_AT_CENTRE: 422,
  NO_ADJACENT_LAND: 422,
  NO_FOUNDATION: 422,
  NO_SUPPORT: 422,
  STALE_TARGET: 409,
  FOUNDATION_IN_USE: 409,
  DESTROY_LIMIT: 429,
  UNDO_EXPIRED: 409,
  NOT_ADMIN: 403,
  ROTATION_INVALID: 422,
  BLOCK_LOCKED: 403,
  NOT_ENOUGH_LETTERS: 409,
  TOO_FAR_FROM_LAND: 422,
  ZONE_RESERVED: 403,
  HOME_PROTECTED: 403,
  HOME_FIXTURE: 403,
  TOWER_SITE: 403,
  PLOT_TAKEN: 409,
  COMMUNITY_BLUEPRINT: 403,
  COMMUNITY_LAND: 403,
  PROTECTED_BLOCK: 403,
  REMOVAL_PAUSED: 403,
  LAND_ON_LAND: 422,
};
const RULE_TEXT: Record<string, string> = {
  WORLD_READ_ONLY: "The world is read-only for now",
  WORLD_DESTROY_OFF: "Destroying is switched off for now",
  WORLD_BLOCKED: "Editing the world is stopped for this account",
  WORLD_RATE_LIMITED: "Too many changes at once. Slow down a little.",
  NOT_ENOUGH_POINTS: "Not enough points",
  CELL_OCCUPIED: "This cell is taken",
  FIRST_BLOCK_AT_CENTRE: "The first block of the world goes to the centre",
  NO_ADJACENT_LAND: "New land must touch existing land on a side",
  NO_FOUNDATION: "There is no land under this cell",
  NO_SUPPORT: "A block must touch another block",
  STALE_TARGET: "This block has changed meanwhile",
  FOUNDATION_IN_USE: "Remove what stands on this land first",
  DESTROY_LIMIT: "You have destroyed enough of other people's blocks for today",
  UNDO_EXPIRED: "It is too late to undo this block",
  NOT_ADMIN: "Only an administrator can do that",
  ROTATION_INVALID: "This block cannot be turned that way",
  BLOCK_LOCKED: "This piece is not open for this account yet",
  NOT_ENOUGH_LETTERS: "Not enough letters in the album for this piece",
  TOO_FAR_FROM_LAND: "A boat or a buoy floats at most 4 cells from land",
  ZONE_RESERVED: "This place belongs to a shared building: build at least one cell away from it",
  HOME_PROTECTED: "This is somebody's protected home plot",
  HOME_FIXTURE: "A home's tree and name plaque are permanent",
  TOWER_SITE: "The typing tower stands here",
  PLOT_TAKEN: "Another home was protected here first",
  COMMUNITY_BLUEPRINT: "This place is kept for the community build: only its own block goes here",
  COMMUNITY_LAND: "The island under the community build stays while it is being built",
  PROTECTED_BLOCK: "Only the person who put this piece here, or the owner of the building it stands on, can remove it",
  REMOVAL_PAUSED: "Authors put their buildings back after you, so you cannot remove other people's blocks for now",
  LAND_ON_LAND: "Land goes at the shore; hills open after a few dozen blocks",
};
/** the trigger's code inside a D1 error message, or null for any other failure */
export const ruleCodeOf = (e: unknown): string | null => {
  const text = e instanceof Error ? e.message : String(e);
  return Object.keys(RULE_STATUS).find((code) => text.includes(code)) ?? null;
};
const MAP_RULES: Record<string, string> = {
  ON_FLAT: "Only vehicles stand on a road; furniture and street pieces on a pavement or a floor, a block above one only beside a wall; nothing on a slab or a bridge",
  FLAT_UNDER_BLOCK: "A road, a floor or a slab cannot go under a block",
  NO_WALL: "Wall decor must hang on a wall block behind it",
  HOLDS_DECOR: "Wall decor hangs on this block. Remove the decor first",
  WOULD_FLOAT: "Removing this block would leave blocks hanging in the air",
  NOTHING_ON_TOP: "Nothing can stand on this block",
  TOPLESS_UNDER_BLOCK: "This block cannot go under another block",
  ON_GROUND_ONLY: "This stands only on a block of land",
};
export const mapRuleError = (code: string): ApiError => new ApiError(code === "WOULD_FLOAT" || code === "HOLDS_DECOR" ? 409 : 422, code, MAP_RULES[code] ?? code);
export const adminOnly = (): ApiError => new ApiError(403, "NOT_ADMIN", RULE_TEXT.NOT_ADMIN!);

export const ruleError = (code: string, details?: unknown): ApiError => new ApiError(RULE_STATUS[code] ?? 409, code, RULE_TEXT[code] ?? code, details);
