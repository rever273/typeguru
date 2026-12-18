import { blockType, isSpecial, type BlockType } from './world.js';

/**
 * TG_013 stage 2: deterministic home plans. A saved recipe (family, explicit options and materials, a quarter turn) always rebuilds the same
 * elements: every material is stored by id and the compatible sets below are frozen per recipe version, so later catalog additions never
 * change a saved home. Pure and free of Three.js: the page draws previews from `planHome`, the Worker will rebuild the same plan.
 *
 * Coordinates are relative to the minimum corner of the plan, x grows right, z towards the viewer (the front faces +z), y = 1 is the first
 * level above the ground; the land under the plan is `land`, not part of the elements. Roof turns follow the catalog (turn 0 rises towards -z).
 */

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
const WALLS = [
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
const TRIMS = [...WALLS, 'oak_log'] as const;
const WINDOWS = ['window_white', 'window_wood', 'window_shutters', 'glass_block'] as const;
const DOORS = ['door_wood', 'door_red', 'door_glass'] as const;
const ROOF_SLOPES = ['roof_red', 'roof_slate', 'roof_green', 'roof_blue', 'roof_thatch'] as const;
/** the cube that goes with each slope (ridges and flat tops) */
const RIDGE_OF: Readonly<Record<(typeof ROOF_SLOPES)[number], string>> = {
    roof_red: 'roof_tiles',
    roof_slate: 'slate_tiles',
    roof_green: 'verdigris',
    roof_blue: 'slate_tiles',
    roof_thatch: 'dark_planks',
};
const ROOF_CUBES = ['roof_tiles', 'slate_tiles', 'verdigris', 'copper', 'metal_sheet', 'dark_planks', 'concrete', 'dark_concrete'] as const;
const CHIMNEYS = ['chimney_brick', 'chimney_stone', 'chimney_dark'] as const;
const COLUMNS = ['column_white', 'column_stone', 'oak_log'] as const;
const RAILINGS = ['fence_wood', 'fence_iron'] as const;
const DECKS = ['oak_planks', 'pine_planks', 'dark_planks', 'birch_planks', 'slab_wood'] as const;
/** v3: the indoor floors of a home's ground storey */
const FLOORS = ['floorboards', 'oak_parquet', 'walnut_parquet', 'tatami', 'slate_floor', 'marble_tiles', 'checker_floor', 'terracotta_floor'] as const;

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
        return !!t && t.sale !== false && !isSpecial(t);
    });
}

// ---- recipes ----
export interface HomeRecipe {
    v: number;
    family: HomeFamily;
    /** the main body, in cells (the porch, wing and stairs come on top) */
    w: number;
    d: number;
    floors: number;
    /** 0 gable with the ridge along x, 1 gable with the ridge along z, 2 hip, 3 flat */
    roofKind: 0 | 1 | 2 | 3;
    porch: boolean;
    /** a lower flat-roofed extension on the right */
    wing: boolean;
    chimney: boolean;
    /** where the door is: 0 centre, 1 left, 2 right */
    entry: 0 | 1 | 2;
    /** windows every 2nd or 3rd wall cell */
    spacing: 2 | 3;
    /** quarter turns of the whole home, counter-clockwise seen from above (the catalog's turn direction) */
    rot: 0 | 1 | 2 | 3;
    wall: string;
    trim: string;
    roof: string;
    window: string;
    door: string;
    chim: string;
    /** v3: the floor of the ground storey (ignored by v1/v2 recipes) */
    floor?: string;
}

interface FamilySpec {
    w: [number, number];
    d: [number, number];
    floors: [number, number];
    roofKinds: readonly number[];
    porch: 'yes' | 'no' | 'always';
    wing: boolean;
    palettes: {
        wall: readonly string[];
        trim: readonly string[];
        roof: readonly string[];
        window: readonly string[];
        door: readonly string[];
        floor: readonly string[];
    };
}

export const FAMILY_SPECS: Readonly<Record<HomeFamily, FamilySpec>> = {
    cottage: {
        w: [5, 7],
        d: [4, 7],
        floors: [1, 2],
        roofKinds: [0, 1, 2],
        porch: 'yes',
        wing: true,
        palettes: {
            wall: ['plaster_white', 'plaster_cream', 'plaster_mint', 'half_timber', 'yellow_brick'],
            trim: ['oak_log', 'dark_planks'],
            roof: ['roof_red', 'roof_slate', 'roof_thatch', 'roof_green'],
            window: ['window_wood', 'window_white', 'window_shutters'],
            door: ['door_wood', 'door_red'],
            floor: ['floorboards', 'oak_parquet', 'terracotta_floor'],
        },
    },
    modern: {
        w: [5, 9],
        d: [5, 7],
        floors: [1, 2],
        roofKinds: [3],
        porch: 'no',
        wing: true,
        palettes: {
            wall: ['concrete', 'white_brick', 'plaster_white', 'dark_concrete'],
            trim: ['dark_concrete', 'concrete'],
            roof: ['roof_slate'],
            window: ['glass_block', 'window_white'],
            door: ['door_glass', 'door_wood'],
            floor: ['slate_floor', 'marble_tiles', 'oak_parquet'],
        },
    },
    nordic: {
        w: [5, 7],
        d: [5, 7],
        floors: [1, 2],
        roofKinds: [1, 0],
        porch: 'yes',
        wing: true,
        palettes: {
            wall: ['barn_red_wood', 'pine_planks', 'white_wood', 'dark_planks'],
            trim: ['white_wood', 'oak_log'],
            roof: ['roof_slate', 'roof_red'],
            window: ['window_white', 'window_wood'],
            door: ['door_wood', 'door_red'],
            floor: ['floorboards', 'oak_parquet'],
        },
    },
    townhouse: {
        w: [5, 5],
        d: [5, 7],
        floors: [2, 3],
        roofKinds: [1, 3],
        porch: 'no',
        wing: false,
        palettes: {
            wall: ['red_brick', 'brown_brick', 'yellow_brick', 'dark_brick'],
            trim: ['stone_bricks', 'limestone'],
            roof: ['roof_slate', 'roof_red'],
            window: ['window_white', 'window_shutters'],
            door: ['door_red', 'door_wood'],
            floor: ['walnut_parquet', 'oak_parquet', 'checker_floor'],
        },
    },
    mediterranean: {
        w: [6, 9],
        d: [5, 7],
        floors: [1, 2],
        roofKinds: [2, 0],
        porch: 'yes',
        wing: true,
        palettes: {
            wall: ['plaster_cream', 'plaster_terracotta', 'plaster_white', 'plaster_pink'],
            trim: ['limestone', 'plaster_white'],
            roof: ['roof_red', 'roof_green'],
            window: ['window_shutters', 'window_wood'],
            door: ['door_wood', 'door_red'],
            floor: ['terracotta_floor', 'marble_tiles'],
        },
    },
    japanese: {
        w: [5, 7],
        d: [5, 7],
        floors: [1, 3],
        roofKinds: [2],
        porch: 'yes',
        wing: false,
        palettes: {
            wall: ['plaster_white', 'plaster_cream', 'white_wood'],
            trim: ['dark_planks', 'oak_log'],
            roof: ['roof_slate', 'roof_blue', 'roof_green'],
            window: ['window_wood', 'window_white'],
            door: ['door_wood'],
            floor: ['tatami', 'floorboards'],
        },
    },
    castle: {
        w: [7, 9],
        d: [7, 9],
        floors: [2, 3],
        roofKinds: [3],
        porch: 'no',
        wing: false,
        palettes: {
            wall: ['stone_masonry', 'stone_bricks', 'limestone', 'dark_brick'],
            trim: ['stone_bricks', 'dark_brick'],
            roof: ['roof_slate', 'roof_red'],
            window: ['window_wood', 'window_white'],
            door: ['door_wood'],
            floor: ['slate_floor', 'walnut_parquet'],
        },
    },
    beach: {
        w: [5, 8],
        d: [5, 7],
        floors: [1, 2],
        roofKinds: [0, 3],
        porch: 'always',
        wing: true,
        palettes: {
            wall: ['white_wood', 'birch_planks', 'plaster_mint', 'plaster_blue', 'plaster_cream'],
            trim: ['oak_log', 'white_wood'],
            roof: ['roof_thatch', 'roof_blue', 'roof_red'],
            window: ['window_white', 'window_wood'],
            door: ['door_wood', 'door_glass'],
            floor: ['floorboards', 'oak_parquet'],
        },
    },
};

export const HOME_BOUNDS = {
    /** the largest body; the real plot (porch, wing, stairs and yard) is derived by `planHome` */
    w: 9,
    d: 9,
    floors: 3,
    /** the widest plot (built land plus the yard) on either axis: one chunk */
    plot: 16,
} as const;

const inSet = (set: readonly string[], id: string): boolean => set.includes(id);

/** why a recipe cannot be built, or null: unknown family, values outside the family's bounds, materials outside the compatible sets, impossible combinations */
export function recipeProblem(r: HomeRecipe): string | null {
    if (r.v !== 1 && r.v !== 2 && r.v !== HOME_RECIPE_VERSION) return 'VERSION';
    const spec = FAMILY_SPECS[r.family];
    if (!spec) return 'FAMILY';
    const int = (n: number, lo: number, hi: number) => Number.isInteger(n) && n >= lo && n <= hi;
    if (!int(r.w, spec.w[0], spec.w[1]) || !int(r.d, spec.d[0], spec.d[1]) || !int(r.floors, spec.floors[0], spec.floors[1])) return 'SIZE';
    if (!spec.roofKinds.includes(r.roofKind)) return 'ROOF';
    if (![0, 1, 2].includes(r.entry) || ![2, 3].includes(r.spacing) || ![0, 1, 2, 3].includes(r.rot)) return 'OPTION';
    if (spec.porch === 'no' && r.porch) return 'PORCH';
    if (spec.porch === 'always' && !r.porch) return 'PORCH';
    if (r.wing && !spec.wing) return 'WING';
    if (
        !inSet(WALLS, r.wall) ||
        !inSet(TRIMS, r.trim) ||
        !inSet(ROOF_SLOPES, r.roof) ||
        !inSet(WINDOWS, r.window) ||
        !inSet(DOORS, r.door) ||
        !inSet(CHIMNEYS, r.chim)
    )
        return 'MATERIAL';
    if (r.v >= 3 && (typeof r.floor !== 'string' || !inSet(FLOORS, r.floor))) return 'MATERIAL';
    for (const id of [r.wall, r.trim, r.roof, r.window, r.door, r.chim, ...(r.v >= 3 ? [r.floor!] : [])]) {
        const t: BlockType | undefined = blockType(id);
        if (!t || t.sale === false || isSpecial(t)) return 'LOCKED';
    }
    if (r.chimney && chimneySite(r, buildBody(r)) === null) return 'CHIMNEY';
    return null;
}

/** a saved draft brought to the current recipe version: an older design gets its style's first floor */
export function upgradeRecipe(r: HomeRecipe): HomeRecipe {
    const floor = r.floor && inSet(FLOORS, r.floor) ? r.floor : FAMILY_SPECS[r.family].palettes.floor[0]!;
    return { ...r, v: HOME_RECIPE_VERSION, floor };
}

/** a small deterministic generator (mulberry32) for "Another design": the same seed gives the same recipe */
export function seededRandom(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** the first valid recipe of a family: the smallest and cheapest sensible design */
export function defaultRecipe(family: HomeFamily): HomeRecipe {
    const s = FAMILY_SPECS[family];
    const r: HomeRecipe = {
        v: HOME_RECIPE_VERSION,
        family,
        w: s.w[0],
        d: s.d[0] % 2 === 0 ? s.d[0] + 1 : s.d[0],
        floors: s.floors[0],
        roofKind: s.roofKinds[0] as HomeRecipe['roofKind'],
        porch: s.porch === 'always',
        wing: false,
        chimney: false,
        entry: 0,
        spacing: 2,
        rot: 0,
        wall: s.palettes.wall[0]!,
        trim: s.palettes.trim[0]!,
        roof: s.palettes.roof[0]!,
        window: s.palettes.window[0]!,
        door: s.palettes.door[0]!,
        chim: 'chimney_brick',
        floor: s.palettes.floor[0]!,
    };
    if (r.d > s.d[1]) r.d = s.d[1];
    return r;
}

/** a random valid design of a family; options that cannot work together are never drawn */
export function randomRecipe(family: HomeFamily, rand: () => number): HomeRecipe {
    const s = FAMILY_SPECS[family];
    const pick = <T>(a: readonly T[]): T => a[Math.floor(rand() * a.length)]!;
    const between = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
    for (let tries = 0; tries < 40; tries++) {
        const roofKind = pick(s.roofKinds) as HomeRecipe['roofKind'];
        const r: HomeRecipe = {
            v: HOME_RECIPE_VERSION,
            family,
            w: between(...s.w),
            d: between(...s.d),
            floors: between(...s.floors),
            roofKind,
            porch: s.porch === 'always' ? true : s.porch === 'yes' && rand() < 0.5,
            wing: s.wing && rand() < 0.4,
            chimney: rand() < 0.5,
            entry: pick([0, 1, 2] as const),
            spacing: pick([2, 3] as const),
            rot: 0,
            wall: pick(s.palettes.wall),
            trim: pick(s.palettes.trim),
            roof: pick(s.palettes.roof),
            window: pick(s.palettes.window),
            door: pick(s.palettes.door),
            chim: pick(CHIMNEYS),
            floor: pick(s.palettes.floor),
        };
        if (recipeProblem(r) === null) return r;
        r.chimney = false;
        if (recipeProblem(r) === null) return r;
    }
    return defaultRecipe(family);
}

// ---- building the plan ----
class Canvas {
    readonly cells = new Map<string, PlanElement>();
    put(x: number, y: number, z: number, type: string, role: PlanRole, rot = 0, required = true): void {
        const t = blockType(type);
        const slot = t?.cat === 'decor' ? `#${rot}` : '';
        this.cells.set(`${x},${y},${z}${slot}`, { x, y, z, type, rot, role, required });
    }
    has(x: number, y: number, z: number): boolean {
        return this.cells.has(`${x},${y},${z}`);
    }
    get(x: number, y: number, z: number): PlanElement | undefined {
        return this.cells.get(`${x},${y},${z}`);
    }
}

interface Body {
    c: Canvas;
    /** columns carrying required elements (land the home needs) */
    w: number;
    d: number;
    /** the cell in front of the door row, and the door column */
    doorX: number;
    frontZ: number;
    /** cubes a chimney may stand on */
    tops: Array<{ x: number; y: number; z: number }>;
    /** the door row of the ground floor: where a plaque may hang (the wall block, a column beside the door) */
    height: number;
}

const doorColumn = (r: HomeRecipe, x0: number, x1: number): number => {
    const mid = Math.floor((x0 + x1) / 2);
    if (r.v >= 2) return r.entry === 0 ? mid : r.entry === 1 ? x0 + 1 : x1 - 1;
    return r.entry === 0 ? mid : r.entry === 1 ? x0 + 2 : x1 - 2;
};

/** a ring of walls on `floors` floors: corner trim, windows by spacing, the door on the front row of the ground floor (when `door`) */
function shell(
    c: Canvas,
    r: HomeRecipe,
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    y: number,
    floors: number,
    doorX: number | null,
    doorOnFloor = 0,
    ground = false,
): number {
    const H = HOME_TUNING.floorHeight;
    for (let f = 0; f < floors; f++) {
        const y0 = y + f * H;
        // v3: the ground storey is floored inside its walls (the guide asks for it after that level's walls)
        if (ground && f === 0 && r.v >= 3 && r.floor) for (let x = x0 + 1; x < x1; x++) for (let z = z0 + 1; z < z1; z++) c.put(x, y0, z, r.floor, 'floor');
        for (let x = x0; x <= x1; x++)
            for (let z = z0; z <= z1; z++) {
                if (x !== x0 && x !== x1 && z !== z0 && z !== z1) continue;
                const cornerX = x === x0 || x === x1;
                const cornerZ = z === z0 || z === z1;
                for (let k = 0; k < H; k++) {
                    const yy = y0 + k;
                    if (cornerX && cornerZ) c.put(x, yy, z, r.trim, 'trim');
                    else if (k === 1 && windowAt(r, x, z, x0, z0, x1, z1) && !(f === doorOnFloor && x === doorX && z === z1))
                        c.put(x, yy, z, r.window, 'window');
                    else c.put(x, yy, z, r.wall, 'wall');
                }
            }
        if (f === doorOnFloor && doorX !== null) c.put(doorX, y0, z1, r.door, 'door', 0);
    }
    return y + floors * H;
}

function windowAt(r: HomeRecipe, x: number, z: number, x0: number, z0: number, x1: number, z1: number): boolean {
    const along = z === z0 || z === z1 ? x - x0 : z - z0;
    const len = z === z0 || z === z1 ? x1 - x0 : z1 - z0;
    if (along < 1 || along > len - 1) return false;
    return along % r.spacing === 1;
}

/** slopes round a rectangle, rising inward; a one-cell-wide centre is capped with ridge cubes */
function hip(c: Canvas, r: HomeRecipe, x0: number, z0: number, x1: number, z1: number, y: number, tops: Body['tops']): void {
    const ridge = ridgeOf(r.roof);
    for (let k = 0; ; k++) {
        const [a, b, e, f] = [x0 + k, z0 + k, x1 - k, z1 - k];
        if (a > e || b > f) return;
        // inner rings rest on a ring of ridge cubes one level down (the slopes of a hip touch nothing else)
        if (k > 0)
            for (let x = a; x <= e; x++)
                for (let z = b; z <= f; z++) if (x === a || x === e || z === b || z === f || a === e || b === f) c.put(x, y + k - 1, z, ridge, 'roofCube');
        if (a === e || b === f) {
            for (let x = a; x <= e; x++)
                for (let z = b; z <= f; z++) {
                    c.put(x, y + k, z, ridge, 'roofCube');
                    tops.push({ x, y: y + k, z });
                }
            return;
        }
        for (let x = a; x <= e; x++) {
            c.put(x, y + k, b, r.roof, 'roofSlope', 2);
            c.put(x, y + k, f, r.roof, 'roofSlope', 0);
        }
        for (let z = b + 1; z < f; z++) {
            c.put(a, y + k, z, r.roof, 'roofSlope', 3);
            c.put(e, y + k, z, r.roof, 'roofSlope', 1);
        }
    }
}

/** a gable roof, the ridge along x (the slopes face front and back) or along z; the gable ends are walls */
function gable(c: Canvas, r: HomeRecipe, x0: number, z0: number, x1: number, z1: number, y: number, alongX: boolean, tops: Body['tops']): void {
    const ridge = ridgeOf(r.roof);
    const [lo, hi] = alongX ? [z0, z1] : [x0, x1];
    const [l0, l1] = alongX ? [x0, x1] : [z0, z1];
    for (let k = 0; lo + k <= hi - k; k++) {
        const a = lo + k;
        const b = hi - k;
        for (let l = l0; l <= l1; l++) {
            const at = (m: number): [number, number] => (alongX ? [l, m] : [m, l]);
            if (a === b) {
                const [px, pz] = at(a);
                c.put(px, y + k, pz, ridge, 'roofCube');
                tops.push({ x: px, y: y + k, z: pz });
            } else {
                const [ax, az] = at(a);
                const [bx, bz] = at(b);
                c.put(ax, y + k, az, r.roof, 'roofSlope', alongX ? 2 : 3);
                c.put(bx, y + k, bz, r.roof, 'roofSlope', alongX ? 0 : 1);
            }
        }
        for (let m = a + 1; m < b; m++) for (const l of [l0, l1]) c.put(alongX ? l : m, y + k, alongX ? m : l, r.wall, 'wall');
    }
}

/** a flat top: roof cubes over the whole rectangle */
function flat(c: Canvas, r: HomeRecipe, x0: number, z0: number, x1: number, z1: number, y: number, tops: Body['tops'], inset = 0): void {
    const cube = ridgeOf(r.roof);
    for (let x = x0; x <= x1; x++)
        for (let z = z0; z <= z1; z++) {
            c.put(x, y, z, cube, 'roofCube');
            const edge = x === x0 || x === x1 || z === z0 || z === z1;
            if (!edge || inset === 0) tops.push({ x, y, z });
        }
}

function buildBody(r: HomeRecipe): Body {
    const c = new Canvas();
    const tops: Body['tops'] = [];
    const { w, d } = r;
    const x0 = 0;
    const x1 = w - 1;
    const z0 = 0;
    const z1 = d - 1;
    const doorX = doorColumn(r, x0, x1);
    let height = 0;
    let frontZ = z1;

    if (r.family === 'beach') {
        // a house on piles: open posts below, a deck floor, the home above; stairs climb to the deck from the front yard
        for (const [x, z] of [
            [x0, z0],
            [x1, z0],
            [x0, z1],
            [x1, z1],
            [doorX, z1],
        ] as Array<[number, number]>)
            c.put(x, 1, z, 'oak_log', 'column');
        for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1 + 1; z++) c.put(x, 2, z, 'oak_planks', 'deck');
        for (const x of [doorX - 1, doorX + 1]) c.put(x, 3, z1 + 1, 'fence_wood', 'railing');
        for (const x of [doorX - 1, doorX, doorX + 1]) c.put(x, 1, z1 + 1, 'oak_log', 'column');
        // two steps up to the deck: one on the ground in front, one on the post at the deck's edge
        c.put(doorX, 1, z1 + 2, 'stairs_wood', 'special', 0);
        c.put(doorX, 2, z1 + 1, 'stairs_wood', 'special', 0);
        const top = shell(c, r, x0, z0, x1, z1, 3, r.floors, doorX, 0, true);
        roofOver(c, r, x0, z0, x1, z1, top, tops);
        height = top + 3;
        frontZ = z1 + 2;
    } else if (r.family === 'japanese') {
        // tiers: each floor is one cell narrower on every side and wears its own eaves
        let [a, b, e, f] = [x0, z0, x1, z1];
        let y = 1;
        for (let t = 0; t < r.floors; t++) {
            const top = shell(c, r, a, b, e, f, y, 1, t === 0 ? doorX : null, 0, t === 0);
            const last = t === r.floors - 1;
            if (last) hip(c, r, a, b, e, f, top, tops);
            else
                for (let x = a; x <= e; x++)
                    for (let z = b; z <= f; z++)
                        if (x === a || x === e || z === b || z === f) c.put(x, top, z, r.roof, 'roofSlope', z === b ? 2 : z === f ? 0 : x === a ? 3 : 1);
            y = top;
            [a, b, e, f] = [a + 1, b + 1, e - 1, f - 1];
            height = top + 2;
        }
    } else if (r.family === 'castle') {
        const top = shell(c, r, x0, z0, x1, z1, 1, r.floors, doorX, 0, true);
        // crenellations: a battlement on every other wall cell of the top ring, towers one block higher at the corners
        for (let x = x0; x <= x1; x++)
            for (let z = z0; z <= z1; z++) {
                if (x !== x0 && x !== x1 && z !== z0 && z !== z1) continue;
                const corner = (x === x0 || x === x1) && (z === z0 || z === z1);
                if (corner) {
                    c.put(x, top, z, r.trim, 'trim');
                    c.put(x, top + 1, z, 'spire_slate', 'special', 0);
                } else if ((x + z) % 2 === 0) c.put(x, top, z, 'battlement', 'special', z === z0 ? 0 : z === z1 ? 2 : x === x0 ? 1 : 3);
            }
        for (let x = x0 + 1; x < x1; x++) for (let z = z0 + 1; z < z1; z++) c.put(x, top - 1, z, ridgeOf(r.roof), 'roofCube');
        for (let x = x0 + 1; x < x1; x++) for (let z = z0 + 1; z < z1; z++) tops.push({ x, y: top - 1, z });
        height = top + 1;
    } else if (r.family === 'modern' && r.floors === 2) {
        // the upper floor is set back from the front and the right, leaving a terrace with a railing on the roof of the ground floor
        const low = shell(c, r, x0, z0, x1, z1, 1, 1, doorX, 0, true);
        const ux1 = x1 - 2;
        const uz1 = z1 - 2;
        flat(c, r, x0, z0, x1, z1, low, tops, 1);
        // the terrace is the cells of the ground-floor roof outside the upper floor
        for (let x = x0; x <= x1; x++)
            for (let z = z0; z <= z1; z++)
                if (x > ux1 || z > uz1) {
                    const t = tops.findIndex((p) => p.x === x && p.z === z && p.y === low);
                    if (t >= 0) tops.splice(t, 1);
                }
        const top = shell(c, r, x0, z0, ux1, uz1, low + 1, 1, null);
        flat(c, r, x0, z0, ux1, uz1, top, tops);
        for (let x = x0; x <= x1; x++)
            for (let z = z0; z <= z1; z++) if ((x > ux1 || z > uz1) && (x === x1 || z === z1)) c.put(x, low + 1, z, 'fence_iron', 'railing', 1);
        height = top + 1;
    } else {
        const top = shell(c, r, x0, z0, x1, z1, 1, r.floors, doorX, 0, true);
        roofOver(c, r, x0, z0, x1, z1, top, tops);
        height = top + (r.roofKind === 3 ? 1 : Math.ceil(Math.min(w, d) / 2));
        if (r.family === 'townhouse' && r.roofKind === 3)
            for (let x = x0; x <= x1; x++)
                for (let z = z0; z <= z1; z++) if (x === x0 || x === x1 || z === z0 || z === z1) c.put(x, top + 1, z, 'fence_iron', 'railing', 1);
    }

    // a porch: two posts and a canopy in front of the door
    if (r.porch && r.family !== 'beach') {
        const pz = z1 + 1;
        c.put(doorX - 1, 1, pz, r.family === 'mediterranean' ? 'column_white' : 'oak_log', 'column');
        c.put(doorX + 1, 1, pz, r.family === 'mediterranean' ? 'column_white' : 'oak_log', 'column');
        c.put(doorX - 1, 2, pz, r.family === 'mediterranean' ? 'column_white' : 'oak_log', 'column');
        c.put(doorX + 1, 2, pz, r.family === 'mediterranean' ? 'column_white' : 'oak_log', 'column');
        for (const x of [doorX - 1, doorX, doorX + 1]) c.put(x, 3, pz, 'slab_wood', 'deck');
        frontZ = pz;
    }
    // a wing: a lower flat-roofed room beside the right wall (its own wall stands next to the house's)
    if (r.wing) {
        const wx0 = x1 + 1;
        const wx1 = x1 + 3;
        const wz0 = z0 + 1;
        const raised = r.family === 'beach';
        if (raised) {
            for (let x = wx0; x <= wx1; x++)
                for (let z = wz0; z <= z1; z++) {
                    if (x !== wx0 + 1 && (z === wz0 || z === z1)) c.put(x, 1, z, 'oak_log', 'column');
                    c.put(x, 2, z, 'oak_planks', 'deck');
                }
        }
        const wtop = shell(c, r, wx0, wz0, wx1, z1, raised ? 3 : 1, 1, null, 0, true);
        flat(c, r, wx0, wz0, wx1, z1, wtop, tops, 1);
    }
    // optional dressing: planters either side of the door, flowers by the corners
    if (r.v === 1 && r.family !== 'beach' && r.family !== 'castle') {
        const dz = z1 + 1;
        if (!r.porch) {
            c.put(doorX - 1, 1, dz, 'planter_red', 'decor', 0, false);
            c.put(doorX + 1, 1, dz, 'planter_yellow', 'decor', 0, false);
        } else {
            c.put(x0, 1, dz, 'flowers_red', 'decor', 0, false);
            c.put(x1, 1, dz, 'flowers_yellow', 'decor', 0, false);
        }
    }
    return { c, w, d, doorX, frontZ, tops, height };
}

function roofOver(c: Canvas, r: HomeRecipe, x0: number, z0: number, x1: number, z1: number, y: number, tops: Body['tops']): void {
    if (r.roofKind === 3) flat(c, r, x0, z0, x1, z1, y, tops);
    else if (r.roofKind === 2) hip(c, r, x0, z0, x1, z1, y, tops);
    else gable(c, r, x0, z0, x1, z1, y, r.roofKind === 0, tops);
}

/** the cell a chimney stands in: on a roof cube the recipe's roof provides, near the back-right of the house; null when the roof has no cube to stand on */
function chimneySite(r: HomeRecipe, b: Body): { x: number; y: number; z: number } | null {
    const free = b.tops.filter((p) => !b.c.has(p.x, p.y + 1, p.z));
    if (!free.length) return null;
    const score = (p: { x: number; y: number; z: number }) => p.y * 100 + (r.entry === 2 ? -p.x : p.x) * 3 - p.z;
    return [...free].sort((p, q) => score(q) - score(p) || p.x - q.x || p.z - q.z)[0] ?? null;
}

// ---- the finished plan ----
export interface HomePlan {
    recipe: HomeRecipe;
    elements: PlanElement[];
    /** columns of ground the home itself needs (every required element stands on one) */
    land: Array<[number, number]>;
    /** columns only optional elements need (planters, flowers) */
    optionalLand: Array<[number, number]>;
    /** the yard: land-or-water cells round the home, `HOME_TUNING.yard` wide */
    yard: Array<[number, number]>;
    /** yard cells where the personal tree can be planted (clear of the door line) */
    treeCells: Array<[number, number]>;
    /** the decor cell where the name plaque hangs, in front of the wall block beside the door */
    plaque: { x: number; y: number; z: number; rot: number } | null;
    size: { width: number; depth: number; height: number };
    /** the cost of the required elements and of the land under them, in characters */
    cost: { land: number; structure: number; total: number; blocks: number };
}

/** quarter turns counter-clockwise seen from above: (x, z) → (z, -x), the catalog's own turn direction */
const turn = (x: number, z: number, n: number): [number, number] => {
    let [a, b] = [x, z];
    for (let i = 0; i < n; i++) [a, b] = [b, -a];
    return [a, b];
};

export function planHome(recipe: HomeRecipe): HomePlan {
    const problem = recipeProblem({ ...recipe, chimney: false });
    if (problem) throw new Error(`home recipe: ${problem}`);
    const body = buildBody(recipe);
    if (recipe.chimney) {
        const site = chimneySite(recipe, body);
        if (!site) throw new Error('home recipe: CHIMNEY');
        body.c.put(site.x, site.y + 1, site.z, recipe.chim, 'chimney');
    }
    const n = recipe.rot;
    const placed = [...body.c.cells.values()].map((e) => {
        const [x, z] = turn(e.x, e.z, n);
        return { ...e, x, z, rot: (e.rot + n) & 3 };
    });
    const turnedPlaque = (() => {
        const wy = (recipe.family === 'beach' ? 3 : 1) + 2;
        for (const px of [body.doorX + 2, body.doorX - 2, body.doorX + 1, body.doorX - 1]) {
            const wall = body.c.get(px, wy, body.d - 1);
            if (
                !wall ||
                wall.role !== 'wall' ||
                body.c.has(px, wy, body.d) ||
                [...body.c.cells.values()].some((e) => e.x === px && e.z === body.d && e.y === wy)
            )
                continue;
            const [x, z] = turn(px, body.d, n);
            return { x, y: wy, z, rot: n & 3 };
        }
        // no room on the front (a porch and a narrow house): the left side wall, near the front
        for (let z = body.d - 2; z >= 1; z--) {
            const wall = body.c.get(0, wy, z);
            if (!wall || wall.role !== 'wall' || [...body.c.cells.values()].some((e) => e.x === -1 && e.y === wy && e.z === z)) continue;
            const [x, tz] = turn(-1, z, n);
            return { x, y: wy, z: tz, rot: (3 + n) & 3 };
        }
        return null;
    })();
    let minX = Infinity;
    let minZ = Infinity;
    for (const e of placed) {
        minX = Math.min(minX, e.x);
        minZ = Math.min(minZ, e.z);
    }
    const shift = (x: number, z: number): [number, number] => [x - minX, z - minZ];
    const elements = placed.map((e) => ({ ...e, x: e.x - minX, z: e.z - minZ })).sort((p, q) => p.y - q.y || p.x - q.x || p.z - q.z || p.rot - q.rot);
    const landSet = new Set<string>();
    const optSet = new Set<string>();
    for (const e of elements) (e.required ? landSet : optSet).add(`${e.x},${e.z}`);
    for (const k of landSet) optSet.delete(k);
    const toList = (s: Set<string>): Array<[number, number]> =>
        [...s].map((k) => k.split(',').map(Number) as [number, number]).sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    const land = toList(landSet);
    const optionalLand = toList(optSet);
    const all = [...land, ...optionalLand];
    const bx0 = Math.min(...all.map((p) => p[0]));
    const bx1 = Math.max(...all.map((p) => p[0]));
    const bz0 = Math.min(...all.map((p) => p[1]));
    const bz1 = Math.max(...all.map((p) => p[1]));
    const Y = recipe.v === 1 ? 2 : HOME_TUNING.yard;
    const taken = new Set([...landSet, ...optSet]);
    const yard: Array<[number, number]> = [];
    for (let x = bx0 - Y; x <= bx1 + Y; x++) for (let z = bz0 - Y; z <= bz1 + Y; z++) if (!taken.has(`${x},${z}`)) yard.push([x, z]);
    // the door line: the column in front of the door, out to the plot edge, stays clear
    const [dx, dz] = shift(...turn(body.doorX, body.d - 1, n));
    const [fx, fz] = turn(0, 1, n);
    const door = new Set<string>();
    for (let i = 1; i <= Y + 3; i++) door.add(`${dx + fx * i},${dz + fz * i}`);
    const edge = (x: number, z: number) => x <= bx0 - Y || x >= bx1 + Y || z <= bz0 - Y || z >= bz1 + Y;
    // The crown fits in one cell. Preserve the original inner ring for saved v1 homes.
    const plaque = turnedPlaque ? { ...turnedPlaque, x: turnedPlaque.x - minX, z: turnedPlaque.z - minZ } : null;
    const treeCells = yard.filter(
        ([x, z]) =>
            (recipe.v === 1 || plaque?.x !== x || plaque.z !== z) &&
            !door.has(`${x},${z}`) &&
            (recipe.v >= 2 || !edge(x, z)) &&
            !(Math.abs(x - dx) <= 1 && Math.abs(z - dz) <= 1),
    );

    let structure = 0;
    let blocks = 0;
    for (const e of elements)
        if (e.required) {
            structure += blockType(e.type)?.cost ?? 0;
            blocks++;
        }
    const landCost = land.length * (blockType('grass')?.cost ?? 10);
    return {
        recipe,
        elements,
        land,
        optionalLand,
        yard,
        treeCells,
        plaque,
        size: { width: bx1 - bx0 + 1, depth: bz1 - bz0 + 1, height: Math.max(...elements.map((e) => e.y)) },
        cost: { land: landCost, structure, total: landCost + structure, blocks },
    };
}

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

/** turns plan elements `n` quarter turns (the catalog's direction) and moves them back to the minimum corner; used to try an ordinary idea at any orientation */
export function turnElements<T extends { x: number; z: number; rot: number }>(elements: readonly T[], n: number): T[] {
    const turned = elements.map((e) => {
        const [x, z] = turn(e.x, e.z, n & 3);
        return { ...e, x, z, rot: (e.rot + n) & 3 };
    });
    const minX = Math.min(...turned.map((e) => e.x));
    const minZ = Math.min(...turned.map((e) => e.z));
    return turned.map((e) => ({ ...e, x: e.x - minX, z: e.z - minZ }));
}

/** the protected rectangle [x0, z0, x1, z1] (footprint plus yard) and the footprint alone, for a plan whose own (0, 0) is the world cell (ox, oz) */
export function plotOf(
    plan: Pick<HomePlan, 'land' | 'optionalLand' | 'recipe'>,
    ox: number,
    oz: number,
): { plot: [number, number, number, number]; core: [number, number, number, number] } {
    const box = (cells: ReadonlyArray<readonly [number, number]>): [number, number, number, number] => [
        ox + Math.min(...cells.map((c) => c[0])),
        oz + Math.min(...cells.map((c) => c[1])),
        ox + Math.max(...cells.map((c) => c[0])),
        oz + Math.max(...cells.map((c) => c[1])),
    ];
    const core = box(plan.land);
    const all = box([...plan.land, ...plan.optionalLand]);
    const y = plan.recipe.v === 1 ? 2 : HOME_TUNING.yard;
    return { core, plot: [all[0] - y, all[1] - y, all[2] + y, all[3] + y] };
}
