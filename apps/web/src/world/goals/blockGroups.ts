import { BLOCK_TYPES, buildPrice, isSpecial } from '@typeguru/core';

// Shared by task selection, placement checks and the palette. Derive membership once.
const dailyGroups = {
    path: 'sidewalk paving_grey paving_red garden_path cobble_pavers brick_path gravel_path',
    garden: 'flowers_red flowers_yellow',
    trees: 'oak_tree pine_tree cherry_tree birch_tree palm_tree',
    shrubs: 'bush hedge',
    earth: '',
    brick: 'red_brick yellow_brick brown_brick white_brick dark_brick stone_bricks',
    planks: 'oak_planks birch_planks pine_planks dark_planks cherry_planks teak_planks',
    stone: '',
    fence: 'fence_wood fence_iron',
    beds: 'planter_red planter_yellow',
    lights: 'wall_lantern wall_lantern_brass',
    windows: 'window_white window_wood window_shutters',
    roof: 'roof_tiles slate_tiles metal_sheet',
    steps: 'stairs_stone stairs_wood stairs_brick',
    seat: 'bench',
    lamp: 'street_lamp',
    rock: 'boulder',
    boats: 'rowboat sailboat buoy',
    shade: 'awning_red awning_green awning_blue',
    structure: '',
    // D226: the building everybody builds together: which blocks count is decided by the cell, not by the type
    community: '',
};
const groups = {
    ...dailyGroups,
    mail: 'mailbox', vine: 'ivy', crate: 'wooden_crate',
    barrel: 'barrel', ac: 'air_conditioner', drain: 'drainpipe drainpipe_copper',
    balcony: 'balcony_iron balcony_wood', cornice: 'cornice_white cornice_stone',
    shutters: 'shutters_green shutters_blue', banner: 'banner_red banner_blue banner_green',
    garland: 'string_lights', clock: 'wall_clock', sign: 'shop_sign',
};
export type DailyGroup = keyof typeof dailyGroups;
export type BlockGroup = keyof typeof groups;
export const groupKeys = Object.keys(dailyGroups) as DailyGroup[];
const members = new Map<BlockGroup, Set<string>>();
export const minimumCost = new Map<BlockGroup, number>();
for (const group of Object.keys(groups) as BlockGroup[]) {
    const ids = new Set(groups[group].split(' '));
    const options = BLOCK_TYPES.filter(b => b.sale !== false && !b.secret && !isSpecial(b) &&
        (group === 'earth' ? b.cat === 'terrain' : group === 'stone' ? b.cat === 'stone' :
            group === 'structure' || group === 'community' ? ['stone', 'wood', 'construction', 'colors', 'architecture'].includes(b.cat) || group === 'community' : ids.has(b.id)));
    members.set(group, new Set(options.map(b => b.id)));
    minimumCost.set(group, Math.min(...options.map(buildPrice)));
}
export const matchesGroup = (type: string, group: BlockGroup) => members.get(group)!.has(type);
export const groupTypes = (group: BlockGroup) => [...members.get(group)!];
