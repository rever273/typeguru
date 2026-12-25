/** The finished plan of a home: its elements turned and moved to the corner, the land, the yard, the plaque, the tree's cells and the cost. */
import { blockType } from '../world.js';
import { buildBody, chimneySite, type Body } from './body.js';
import type { HomeRecipe } from './families.js';
import { HOME_TUNING, type PlanElement } from './materials.js';
import { recipeProblem } from './recipes.js';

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

/** where the name plaque hangs, turned with the home: on the front beside the door, else on the left side wall; null when neither has room */
function plaqueSite(recipe: HomeRecipe, body: Body): HomePlan['plaque'] {
    const n = recipe.rot;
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
}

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
    const turnedPlaque = plaqueSite(recipe, body);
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
