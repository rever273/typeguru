/** Camera jumps of TypeWorld that first load the chunks around the target, so the view never opens on an empty sea. */
import type { WorldHomeState, WorldState } from '@typeguru/contracts';
import { findShore, pickCoastChunk, WORLD } from '@typeguru/core';
import type { CameraView, WorldEngine } from './engine';
import type { WorldSync } from './sync';

/**
 * The farthest zoom TypeWorld opens at, by the height of its view in CSS pixels: about the middle of the whole range (0.08 to 5, a step of
 * the wheel multiplies it), 0.5, where a cell is at least about 12 pixels tall; a low view (a phone) opens closer, never closer than 1. A
 * view farther out than this comes back to it; every closer one is kept as it was (owner, 2026-12-22).
 */
export const openingZoom = (height: number): number => Math.min(1, Math.max(0.5, (12 * 30) / Math.max(1, height)));
/** a remembered view opens at its place, turn and zoom, but not farther out than the opening zoom (the person zooms out again if wanted) */
export const openingView = (saved: CameraView, height: number): CameraView => ({ ...saved, zoom: Math.max(saved.zoom || 0, openingZoom(height)) });
/** the turn and tilt of a remembered view: a page that opens at the person's home keeps them */
export const savedTurn = (saved: CameraView | null): Partial<CameraView> =>
    saved && Number.isFinite(saved.azimuth) && Number.isFinite(saved.polar) ? { azimuth: saved.azimuth, polar: saved.polar } : {};

/** the zoom of a page that opens at the person's home */
const HOME_ZOOM = 1.4;

/**
 * Where a page opens before the server has answered: the remembered view, or the home with "always return home" on. Null: it waits for the
 * answer (a first visit, a link to a place, a home whose place this browser does not know yet).
 */
export function earlyOpening(o: { search: string; offer: boolean; homeWanted: boolean; homeAt: readonly [number, number] | null; saved: CameraView | null; height: number }): { at: 'home' | 'saved'; view: Partial<CameraView> & { x: number; z: number } } | null {
    const query = new URLSearchParams(o.search);
    if (o.offer || ['goal', 'x', 'z', 'home'].some((k) => query.has(k))) return null;
    if (o.homeWanted) return o.homeAt ? { at: 'home', view: { ...savedTurn(o.saved), x: o.homeAt[0], z: o.homeAt[1], zoom: HOME_ZOOM } } : null;
    return o.saved && Number.isFinite(o.saved.x) ? { at: 'saved', view: openingView(o.saved, o.height) } : null;
}

/**
 * The server's answer about the person's own home (null: it did not answer): the place to stand at, and what this browser remembers of it
 * (undefined: nothing new). Without an answer the page stays at the home it opened at.
 */
export function homeAnswer(own: Pick<WorldHomeState, 'status' | 'plot' | 'expired'> | null, early: 'home' | 'saved' | null, homeAt: [number, number] | null): { target: [number, number] | null; remember?: [number, number] | null } {
    if (!own) return { target: early === 'home' ? homeAt : null };
    const target = own.status !== 'none' && own.plot && !own.expired ? centreOfPlot(own.plot) : null;
    return { target, remember: target };
}
export const centreOfPlot = (p: readonly number[]): [number, number] => [Math.round((p[0]! + p[2]!) / 2), Math.round((p[1]! + p[3]!) / 2)];

/** the chunk at (cx, cz) and the eight around it */
const chunksAround = (cx: number, cz: number): Array<[number, number]> => {
    const around: Array<[number, number]> = [];
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) around.push([cx + dx, cz + dz]);
    return around;
};

/** D151: moves the camera to a builder's newest block (its chunks first, so the view does not open on an empty sea); `turn` also turns it */
export async function goHome(engine: WorldEngine, sync: WorldSync, [x, z]: [number, number], turn: Partial<CameraView> = {}): Promise<void> {
    const cx = Math.floor(x / WORLD.chunk);
    const cz = Math.floor(z / WORLD.chunk);
    const around = chunksAround(cx, cz);
    await sync.ensure(around, [cx, cz]).catch(() => {});
    engine.setView({ ...turn, x, z, zoom: HOME_ZOOM });
}

/** "Latest builds": the place after the one shown last, round and round; the newest when none was shown or that one is no longer in the list */
export function nextBuild<P extends { x: number; z: number }>(places: readonly P[], shown: P | null): P | undefined {
    const at = shown ? places.findIndex((p) => p.x === shown.x && p.z === shown.z) : -1;
    return places[(at + 1) % places.length];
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
    await sync.ensure(around, [pick.cx, pick.cz]).catch(() => {});
    const shore = findShore(engine, pick.cx, pick.cz, pick.dir);
    const x = shore ? shore.x + pick.dir[0] * 5 : pick.cx * WORLD.chunk + 8;
    const z = shore ? shore.z + pick.dir[1] * 5 : pick.cz * WORLD.chunk + 8;
    engine.setView({ x, z, zoom: 1.2 });
}
