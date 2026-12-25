/**
 * TG_013 stage 2: deterministic home plans. A saved recipe (family, explicit options and materials, a quarter turn) always rebuilds the same
 * elements: every material is stored by id and the compatible sets below are frozen per recipe version, so later catalog additions never
 * change a saved home. Pure and free of Three.js: the page draws previews from `planHome`, the Worker will rebuild the same plan.
 *
 * Coordinates are relative to the minimum corner of the plan, x grows right, z towards the viewer (the front faces +z), y = 1 is the first
 * level above the ground; the land under the plan is `land`, not part of the elements. Roof turns follow the catalog (turn 0 rises towards -z).
 */
export {
    compatibleTypes,
    HOME_FAMILIES,
    HOME_MATERIALS,
    HOME_RECIPE_VERSION,
    HOME_TUNING,
    ridgeOf,
    ROLE_SETS,
    roleOfType,
    satisfies,
    type HomeFamily,
    type PlanElement,
    type PlanRole,
} from './homes/materials.js';
export * from './homes/families.js';
export * from './homes/recipes.js';
export * from './homes/plan.js';
