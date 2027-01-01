import { blockType, cellKey, chunkOf, isWallDecor, isWallSurface, placementError, wallBehind, type MapView } from '@typeguru/core';
import type { WorldHomeState } from '@typeguru/contracts';
import { isPendingId, type SyncBlock } from '../sync';
import { groupTypes, matchesGroup } from './blockGroups';
import { candidates, suggestions, type Suggestion, type Theme } from './homeThemes';

type Bounds = NonNullable<WorldHomeState['plot']>;
type Site = Pick<WorldHomeState,'core'|'tree'|'plaque'> & { plot: Bounds };
export interface PlotSummary { done: Set<Suggestion>; space: number; walls: number; path: boolean }
const inside = ([x0,z0,x1,z1]: Bounds, x: number,z: number) => x >= x0 && x <= x1 && z >= z0 && z <= z1;
const types = new Map(suggestions.map(id => [id, groupTypes(id)]));
const wall = (id: Suggestion) => isWallDecor(types.get(id)?.[0]);

export function summarisePlot(site: Site, loaded: (cx: number,cz: number) => boolean,
    chunk: (cx: number,cz: number) => SyncBlock[]): PlotSummary | null {
    const [x0,z0,x1,z1] = site.plot;
    const blocks: SyncBlock[] = [];
    for (let cx = chunkOf(x0); cx <= chunkOf(x1); cx++) for (let cz = chunkOf(z0); cz <= chunkOf(z1); cz++) {
        if (!loaded(cx,cz)) return null;
        for (const b of chunk(cx,cz)) if (!isPendingId(b.id) && inside(site.plot,b.x,b.z)) blocks.push(b);
    }
    const cells = new Map<string, SyncBlock>();
    const decor = new Map<string, number[]>();
    const done = new Set<Suggestion>();
    const yard = (x:number,z:number) => !site.core || !inside(site.core,x,z);
    const reserved = (x:number,z:number) => (site.tree?.x === x && site.tree.z === z) ||
        (site.plaque?.x === x && site.plaque.z === z);
    for (const b of blocks) {
        const key = cellKey(b.x,b.y,b.z);
        cells.set(key,b);
        if (isWallDecor(b.type)) decor.set(key,[...decor.get(key) ?? [],b.rot]);
        if (b.y > 0 && (isWallDecor(b.type) || yard(b.x,b.z))) {
            for (const id of suggestions) if (id !== 'path' && matchesGroup(b.type,id)) done.add(id);
        }
    }
    const map: MapView = {
        land: 1, has: (x,y,z) => cells.has(cellKey(x,y,z)),
        typeAt: (x,y,z) => cells.get(cellKey(x,y,z))?.type,
        decorRots: (x,y,z) => decor.get(cellKey(x,y,z)) ?? [],
    };
    let space = 0, walls = 0, path = false;
    for (const b of blocks) {
        if (b.y === 0 && yard(b.x,b.z) && !reserved(b.x,b.z) && !placementError(map,'bench',b.x,1,b.z,0)) space++;
        if (b.y > 0 && isWallSurface(b.type)) {
            for (let rot=0; rot<4; rot++) {
                const [dx,dz] = wallBehind(rot);
                const x = b.x-dx, z = b.z-dz;
                if (inside(site.plot,x,z) && !reserved(x,z) && !placementError(map,'wall_lantern',x,b.y,z,rot)) walls++;
            }
        }
        if (blockType(b.type)?.shape !== 'door') continue;
        // Follow the outward door line through the yard. The original foundation never counts.
        const [dx,dz] = wallBehind(b.rot);
        let complete = true, possible = true, length = 0;
        for (let x=b.x-dx,z=b.z-dz; inside(site.plot,x,z); x-=dx,z-=dz) {
            if (!yard(x,z)) continue;
            length++;
            const tile = cells.get(cellKey(x,1,z));
            if (tile && matchesGroup(tile.type,'path')) continue;
            complete = false;
            if (reserved(x,z) || placementError(map,'sidewalk',x,1,z,0)) possible = false;
        }
        if (length && possible) path = true;
        if (length && complete) done.add('path');
    }
    return { done, space, walls, path };
}

export const HOME_TARGET = 3;

export function chooseHomeTasks(key: string, theme: Theme, plot: PlotSummary, saved: Suggestion[] = [], skip?: Suggestion) {
    const result: Suggestion[] = [];
    const remaining = HOME_TARGET - plot.done.size;
    if (remaining <= 0) return result;
    let { space, walls } = plot;
    // replacing goes on down the list from the replaced one, so a second press does not bring the first one back
    const list = candidates(key,theme);
    const from = skip ? list.indexOf(skip) + 1 : 0;
    for (const id of new Set([...saved, ...list.slice(from), ...list.slice(0, from)])) {
        if (id === skip || !types.get(id)?.length || plot.done.has(id)) continue;
        if (id === 'path' && !plot.path) continue;
        if (wall(id)) {
            if (!walls) continue;
            walls--;
        } else {
            if (!space) continue;
            space--;
        }
        result.push(id);
        if (result.length === remaining) break;
    }
    return result;
}
