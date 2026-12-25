/** The recipe of a home and what each style (family) allows: sizes, roofs, options and palettes. */
import type { HomeFamily } from './materials.js';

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
