/** Camera jumps of TypeWorld that first load the chunks around the target, so the view never opens on an empty sea. */
import type { WorldState } from '@typeguru/contracts';
import { findShore, pickCoastChunk, WORLD } from '@typeguru/core';
import type { WorldEngine } from './engine';
import type { WorldSync } from './sync';

/** the chunk at (cx, cz) and the eight around it */
const chunksAround = (cx: number, cz: number): Array<[number, number]> => {
    const around: Array<[number, number]> = [];
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) around.push([cx + dx, cz + dz]);
    return around;
};

/** D151: moves the camera to a builder's newest block (its chunks first, so the view does not open on an empty sea) */
export async function goHome(engine: WorldEngine, sync: WorldSync, [x, z]: [number, number]): Promise<void> {
    const cx = Math.floor(x / WORLD.chunk);
    const cz = Math.floor(z / WORLD.chunk);
    const around = chunksAround(cx, cz);
    await sync.ensure(around, [cx, cz]).catch(() => {});
    engine.setView({ x, z, zoom: 1.4 });
}

/** moves the camera to a real coast: the less built side of the centre, a shore cell of a loaded chunk, with water in view */
export async function goCoast(engine: WorldEngine, sync: WorldSync, s: WorldState, seed: number): Promise<void> {
    const pick = pickCoastChunk(
        (s.landChunks ?? []).map(([cx, cz, land]) => ({ cx, cz, land })),
        seed,
    );
    if (!pick) {
        engine.setView({ x: 0, z: 0, zoom: 1.4 });
        return;
    }
    const around = chunksAround(pick.cx, pick.cz);
    await sync.ensure(around, [pick.cx, pick.cz]);
    const shore = findShore(engine, pick.cx, pick.cz, pick.dir);
    const x = shore ? shore.x + pick.dir[0] * 5 : pick.cx * WORLD.chunk + 8;
    const z = shore ? shore.z + pick.dir[1] * 5 : pick.cz * WORLD.chunk + 8;
    engine.setView({ x, z, zoom: 1.2 });
}
