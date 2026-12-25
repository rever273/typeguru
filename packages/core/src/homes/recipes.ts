/** Checking a home's recipe, bringing an old one up to date, and making the first or a random design of a style. */
import { blockType, isSpecial, type BlockType } from '../world.js';
import { buildBody, chimneySite } from './body.js';
import { FAMILY_SPECS, type HomeRecipe } from './families.js';
import { CHIMNEYS, DOORS, FLOORS, HOME_RECIPE_VERSION, inSet, ROOF_SLOPES, TRIMS, WALLS, WINDOWS, type HomeFamily } from './materials.js';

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
