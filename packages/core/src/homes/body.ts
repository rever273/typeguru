/** The body of a home, unturned: its walls, windows, door and roof by style, then the porch, the wing and the dressing. */
import { blockType } from '../world.js';
import type { HomeRecipe } from './families.js';
import { HOME_TUNING, ridgeOf, type PlanElement, type PlanRole } from './materials.js';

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

export interface Body {
    c: Canvas;
    /** the depth of the walls: the row in front of the door is z = d */
    d: number;
    /** the door's column */
    doorX: number;
    /** cubes a chimney may stand on */
    tops: Array<{ x: number; y: number; z: number }>;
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

/** the rectangle of the ground floor's walls and the column of the door in its front row */
interface Walls {
    x0: number;
    z0: number;
    x1: number;
    z1: number;
    doorX: number;
}

/** a house on piles: open posts below, a deck floor, the home above; stairs climb to the deck from the front yard */
function beachHouse(c: Canvas, r: HomeRecipe, { x0, z0, x1, z1, doorX }: Walls, tops: Body['tops']): void {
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
}

/** tiers: each floor is one cell narrower on every side and wears its own eaves */
function tieredHouse(c: Canvas, r: HomeRecipe, { x0, z0, x1, z1, doorX }: Walls, tops: Body['tops']): void {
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
    }
}

/** a keep with a crenellated top and a tower on each corner */
function castleHouse(c: Canvas, r: HomeRecipe, { x0, z0, x1, z1, doorX }: Walls, tops: Body['tops']): void {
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
}

/** two floors, the upper one set back from the front and the right, leaving a terrace with a railing on the roof of the ground floor */
function terraceHouse(c: Canvas, r: HomeRecipe, { x0, z0, x1, z1, doorX }: Walls, tops: Body['tops']): void {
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
}

/** straight walls under the recipe's roof (a railing round a townhouse's flat one) */
function plainHouse(c: Canvas, r: HomeRecipe, { x0, z0, x1, z1, doorX }: Walls, tops: Body['tops']): void {
    const top = shell(c, r, x0, z0, x1, z1, 1, r.floors, doorX, 0, true);
    roofOver(c, r, x0, z0, x1, z1, top, tops);
    if (r.family === 'townhouse' && r.roofKind === 3)
        for (let x = x0; x <= x1; x++)
            for (let z = z0; z <= z1; z++) if (x === x0 || x === x1 || z === z0 || z === z1) c.put(x, top + 1, z, 'fence_iron', 'railing', 1);
}

/** two posts and a canopy in front of the door */
function porch(c: Canvas, r: HomeRecipe, { z1, doorX }: Walls): void {
    const pz = z1 + 1;
    const post = r.family === 'mediterranean' ? 'column_white' : 'oak_log';
    for (const y of [1, 2]) for (const x of [doorX - 1, doorX + 1]) c.put(x, y, pz, post, 'column');
    for (const x of [doorX - 1, doorX, doorX + 1]) c.put(x, 3, pz, 'slab_wood', 'deck');
}

/** a lower flat-roofed room beside the right wall (its own wall stands next to the house's) */
function wing(c: Canvas, r: HomeRecipe, { z0, x1, z1 }: Walls, tops: Body['tops']): void {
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

/** optional dressing: planters either side of the door, flowers by the corners */
function dressing(c: Canvas, r: HomeRecipe, { x0, x1, z1, doorX }: Walls): void {
    const dz = z1 + 1;
    if (!r.porch) {
        c.put(doorX - 1, 1, dz, 'planter_red', 'decor', 0, false);
        c.put(doorX + 1, 1, dz, 'planter_yellow', 'decor', 0, false);
    } else {
        c.put(x0, 1, dz, 'flowers_red', 'decor', 0, false);
        c.put(x1, 1, dz, 'flowers_yellow', 'decor', 0, false);
    }
}

export function buildBody(r: HomeRecipe): Body {
    const c = new Canvas();
    const tops: Body['tops'] = [];
    const { w, d } = r;
    const doorX = doorColumn(r, 0, w - 1);
    const walls: Walls = { x0: 0, z0: 0, x1: w - 1, z1: d - 1, doorX };
    if (r.family === 'beach') beachHouse(c, r, walls, tops);
    else if (r.family === 'japanese') tieredHouse(c, r, walls, tops);
    else if (r.family === 'castle') castleHouse(c, r, walls, tops);
    else if (r.family === 'modern' && r.floors === 2) terraceHouse(c, r, walls, tops);
    else plainHouse(c, r, walls, tops);
    if (r.porch && r.family !== 'beach') porch(c, r, walls);
    if (r.wing) wing(c, r, walls, tops);
    if (r.v === 1 && r.family !== 'beach' && r.family !== 'castle') dressing(c, r, walls);
    return { c, d, doorX, tops };
}

function roofOver(c: Canvas, r: HomeRecipe, x0: number, z0: number, x1: number, z1: number, y: number, tops: Body['tops']): void {
    if (r.roofKind === 3) flat(c, r, x0, z0, x1, z1, y, tops);
    else if (r.roofKind === 2) hip(c, r, x0, z0, x1, z1, y, tops);
    else gable(c, r, x0, z0, x1, z1, y, r.roofKind === 0, tops);
}

/** the cell a chimney stands in: on a roof cube the recipe's roof provides, near the back-right of the house; null when the roof has no cube to stand on */
export function chimneySite(r: HomeRecipe, b: Body): { x: number; y: number; z: number } | null {
    const free = b.tops.filter((p) => !b.c.has(p.x, p.y + 1, p.z));
    if (!free.length) return null;
    const score = (p: { x: number; y: number; z: number }) => p.y * 100 + (r.entry === 2 ? -p.x : p.x) * 3 - p.z;
    return [...free].sort((p, q) => score(q) - score(p) || p.x - q.x || p.z - q.z)[0] ?? null;
}
