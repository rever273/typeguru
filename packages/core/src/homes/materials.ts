/** What a home is made of: the roles of planned elements and the compatible material sets of each role. */
import { blockType, isFlat, isSpecial } from '../world.js';

/** v3: the ground storey has a floor (indoor tiles) inside its walls; saved v1/v2 homes keep their plans */
export const HOME_RECIPE_VERSION = 3;
/** the tunable numbers of homes (one place) */
export const HOME_TUNING = {
    /** cells of yard on every side of the built land */
    yard: 1,
    /** the height of one floor in blocks */
    floorHeight: 3,
    /** days without meaningful progress before an unfinished home stops being protected (a completed home never expires) */
    inactivityDays: 7,
    /** minutes a chosen design waits for its first paid build before the choice lapses (it protects nothing meanwhile) */
    pendingMinutes: 60,
} as const;

export const HOME_FAMILIES = ['cottage', 'modern', 'nordic', 'townhouse', 'mediterranean', 'japanese', 'castle', 'beach'] as const;
export type HomeFamily = (typeof HOME_FAMILIES)[number];

/** what a planned element is for: a wall never satisfies a window, a roof slope never satisfies a flat top */
export type PlanRole =
    | 'wall'
    | 'trim'
    | 'window'
    | 'door'
    | 'roofSlope'
    | 'roofCube'
    | 'chimney'
    | 'column'
    | 'railing'
    | 'deck'
    | 'floor'
    | 'special'
    | 'decor';

export interface PlanElement {
    x: number;
    y: number;
    z: number;
    type: string;
    rot: number;
    role: PlanRole;
    /** only required elements count towards completion; decoration, gardens and paths are optional */
    required: boolean;
}

// ---- compatible material sets (frozen for recipe version 1) ----
export const WALLS = [
    'plaster_white',
    'plaster_cream',
    'plaster_terracotta',
    'plaster_blue',
    'plaster_pink',
    'plaster_mint',
    'red_brick',
    'yellow_brick',
    'brown_brick',
    'white_brick',
    'dark_brick',
    'stone_masonry',
    'stone_bricks',
    'limestone',
    'concrete',
    'dark_concrete',
    'adobe',
    'half_timber',
    'oak_planks',
    'pine_planks',
    'birch_planks',
    'dark_planks',
    'white_wood',
    'barn_red_wood',
] as const;
export const TRIMS = [...WALLS, 'oak_log'] as const;
export const WINDOWS = ['window_white', 'window_wood', 'window_shutters', 'glass_block'] as const;
export const DOORS = ['door_wood', 'door_red', 'door_glass'] as const;
export const ROOF_SLOPES = ['roof_red', 'roof_slate', 'roof_green', 'roof_blue', 'roof_thatch'] as const;
/** the cube that goes with each slope (ridges and flat tops) */
const RIDGE_OF: Readonly<Record<(typeof ROOF_SLOPES)[number], string>> = {
    roof_red: 'roof_tiles',
    roof_slate: 'slate_tiles',
    roof_green: 'verdigris',
    roof_blue: 'slate_tiles',
    roof_thatch: 'dark_planks',
};
const ROOF_CUBES = ['roof_tiles', 'slate_tiles', 'verdigris', 'copper', 'metal_sheet', 'dark_planks', 'concrete', 'dark_concrete'] as const;
export const CHIMNEYS = ['chimney_brick', 'chimney_stone', 'chimney_dark'] as const;
const COLUMNS = ['column_white', 'column_stone', 'oak_log'] as const;
const RAILINGS = ['fence_wood', 'fence_iron'] as const;
const DECKS = ['oak_planks', 'pine_planks', 'dark_planks', 'birch_planks', 'slab_wood'] as const;
/** v3: the indoor floors of a home's ground storey */
export const FLOORS = ['floorboards', 'oak_parquet', 'walnut_parquet', 'tatami', 'slate_floor', 'marble_tiles', 'checker_floor', 'terracotta_floor'] as const;

/** the types that may stand in place of a planned element, by role (a role not listed here matches only the exact planned type) */
export const ROLE_SETS: Readonly<Partial<Record<PlanRole, readonly string[]>>> = {
    wall: WALLS,
    trim: TRIMS,
    window: WINDOWS,
    door: DOORS,
    roofSlope: ROOF_SLOPES,
    roofCube: ROOF_CUBES,
    chimney: CHIMNEYS,
    column: COLUMNS,
    railing: RAILINGS,
    deck: DECKS,
    floor: FLOORS,
};

export const HOME_MATERIALS = { wall: WALLS, trim: TRIMS, window: WINDOWS, door: DOORS, roof: ROOF_SLOPES, chimney: CHIMNEYS, floor: FLOORS } as const;
export const ridgeOf = (roof: string): string => RIDGE_OF[roof as keyof typeof RIDGE_OF] ?? 'roof_tiles';

/** may `typeId` stand where `el` is planned? (set by role; an unlisted role needs the exact type) */
export function satisfies(el: Pick<PlanElement, 'type' | 'role'>, typeId: string): boolean {
    if (typeId === el.type) return true;
    const set = ROLE_SETS[el.role];
    return !!set && set.includes(typeId) && !!set.includes(el.type);
}

/** the swatches offered for an element: types it accepts that are open to everybody and on sale */
export function compatibleTypes(el: Pick<PlanElement, 'type' | 'role'>): string[] {
    const set = ROLE_SETS[el.role];
    if (!set || !set.includes(el.type)) return [el.type];
    return set.filter((id) => {
        const t = blockType(id);
        // a thin piece only where a thin one is planned: on a slab in place of a plank deck nothing of the level above could stand
        return !!t && t.sale !== false && !isSpecial(t) && (isFlat(el.type) || !isFlat(id));
    });
}

/** is it one of the types of a set? */
export const inSet = (set: readonly string[], id: string): boolean => set.includes(id);

/** the roles of an ordinary idea's blocks, so every plan is a guide with swappable materials (decor, plants and street furniture are optional) */
export function roleOfType(typeId: string): { role: PlanRole; required: boolean } {
    const t = blockType(typeId);
    if (!t) return { role: 'special', required: true };
    if (WINDOWS.includes(typeId as (typeof WINDOWS)[number])) return { role: 'window', required: true };
    if (t.shape === 'door') return { role: 'door', required: true };
    if (t.shape === 'roof') return { role: 'roofSlope', required: true };
    if (t.shape === 'chimney') return { role: 'chimney', required: true };
    if (t.cat === 'decor') return { role: 'decor', required: false };
    if (t.cat === 'nature' || t.cat === 'street' || t.cat === 'winter' || t.cat === 'harbor' || t.cat === 'interior')
        return { role: 'special', required: false };
    if (t.shape === 'fence') return { role: 'railing', required: false };
    if (t.shape === 'column') return { role: 'column', required: true };
    if (t.shape === 'cube' && ['construction', 'stone', 'wood', 'colors'].includes(t.cat) && inSet(WALLS, typeId)) return { role: 'wall', required: true };
    return { role: 'special', required: true };
}
