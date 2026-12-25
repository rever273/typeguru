/**
 * TypeWorld (D126): the shared building world. The catalog of block types and the pure placement rules are here, so the Worker (prices,
 * foundation, rotation and height rules) and the page (shapes, materials, previews) use one source. The database triggers of migration
 * 0020 are the authority for the rules that depend on the map; `placementError` mirrors them for the local preview only. Each subject has
 * its module in world/; this file is their public side.
 */
export { cellKey, chunkKey, chunkOf, WORLD, WORLD_GUEST_BUILD_LIMIT } from "./world/grid.js";
export * from "./world/blockTypes.js";
export * from "./world/unlocks.js";
export { ACHIEVEMENT_PIECES, BLOCK_TYPES, blockType, CATALOG_VERSION, RARE_PRICES } from "./world/catalog.js";
export * from "./world/prices.js";
export * from "./world/traits.js";
export * from "./world/placement.js";
export * from "./world/removal.js";
export * from "./world/coast.js";
export * from "./world/chunks.js";
