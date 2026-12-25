import { useRef, type RefObject } from 'react';
import type { WorldHomeState } from '@typeguru/contracts';
import { blockType, buildFactor, buildPrice, isLandBump, isProtectedType, isWallDecor, mayTakeOffBuilding, placementError, removalError, removalKind, removalPrice, REMOVAL_FACTOR, wallBehind, wallRot, wallRotAt, WORLD, type NeighbourAt } from '@typeguru/core';
import { communityTurn, inActiveCommunity, restrictionOf } from '../communityView';
import type { Block, Hover, WorldEngine } from '../engine';
import { isPendingId } from '../sync';
import type { BlockInfos } from './useBlockTip';
import type { WorldPlots } from './useWorldPlots';
import type { LiveView, Target } from '../worldPageConfig';

export type ChangeQuotes = ReturnType<typeof useChangeQuotes>;

/** what the pointer would build or remove, why it cannot, and at what price: from what this page knows (the server decides) */
export function useChangeQuotes({ engineRef, live, shiftRef, infosRef, mine, home, plotTrees }: {
    engineRef: RefObject<WorldEngine | null>;
    live: RefObject<LiveView>;
    shiftRef: RefObject<boolean>;
    infosRef: RefObject<BlockInfos>;
    mine: RefObject<Set<number>>;
    home: WorldHomeState | null;
    plotTrees: WorldPlots['plotTrees'];
}) {
    const targetOf = (h: Hover): Target | null => {
        const { mode: m } = live.current;
        if (!h) return null;
        if (m === 'build' && !live.current.typeId) return null;
        if (m === 'destroy') return h.kind === 'block' ? { kind: 'destroy', block: h.block } : null;
        const { rot: r, typeId: id } = live.current;
        if (h.kind === 'water') return { kind: 'build', x: h.x, y: 0, z: h.z, rot: r };
        const cell = (x: number, y: number, z: number, facing: number | null): Target => {
            // D143: wall decor faces away from the wall it was pointed at, or turns to a wall next to the cell
            const engine = engineRef.current;
            // D211: the right block of the community idea's cell takes the blueprint's turn by itself
            const turn = id ? communityTurn(x, y, z, id) : null;
            if (turn !== null) return { kind: 'build', x, y, z, rot: turn };
            if (!isWallDecor(id ?? undefined) || !engine) return { kind: 'build', x, y, z, rot: r };
            const map = { has: engine.has, typeAt: (a: number, b: number, c: number) => engine.blockAt(a, b, c)?.type };
            return { kind: 'build', x, y, z, rot: facing ?? wallRotAt(map, x, y, z, r, id ?? undefined) };
        };
        // Shift: the cell under the block (under a canopy, which the camera cannot see from below)
        if (shiftRef.current) return h.block.y >= 2 ? cell(h.block.x, h.block.y - 1, h.block.z, null) : null;
        const [nx, ny, nz] = h.normal;
        const y = h.block.y + ny;
        if (y < 0 || y > WORLD.maxY) return null;
        // a cutaway: building goes on in the layers shown, never in the hidden ones above
        const cut = engineRef.current?.cut;
        if (cut != null && y > cut) return null;
        return cell(h.block.x + nx, y, h.block.z + nz, ny === 0 ? wallRot(nx, nz) : null);
    };

    /** why the target cannot be done (null: it can), from what this page knows; the server decides */
    const refusal = (target: Target): string | null => {
        const engine = engineRef.current;
        const { typeId: id, state: s } = live.current;
        if (!engine || !s) return 'LOADING';
        if (target.kind === 'build' && !id) return 'LOADING';
        const cell = target.kind === 'build' ? target : target.block;
        if (target.kind === 'build' || cell.y === 0) {
            const atTree = (tree: { x: number; z: number }) => tree.x === cell.x && tree.z === cell.z;
            if ((home?.tree && atTree(home.tree)) || plotTrees.some(atTree)) return 'HOME_FIXTURE';
        }
        const map = {
            has: engine.has,
            land: s.figures.land,
            typeAt: (x: number, y: number, z: number) => engine.blockAt(x, y, z)?.type,
            rotAt: (x: number, y: number, z: number) => engine.blockAt(x, y, z)?.rot,
            decorRots: engine.decorRots,
        };
        // D237: the one rule of the shared buildings, the Worker's too
        const shared = restrictionOf(live.current.adminOn, { kind: target.kind, x: cell.x, y: cell.y, z: cell.z, type: target.kind === 'build' ? id! : target.block.type, ...(target.kind === 'destroy' ? { rot: target.block.rot } : {}) });
        // (one's own block of the last minute goes free as an undo, there too)
        if (shared && !(target.kind === 'destroy' && freeRemoval(target.block))) return shared.code;
        // D215, D219: a protected piece goes only by its builder, the owner of the building it stands on, or admin mode (the Worker's rule)
        if (target.kind === 'destroy' && !live.current.adminOn && isProtectedType(target.block.type) && !isMine(target.block.id) && !isPendingId(target.block.id)) {
            const under = engine.blockAt(cell.x, cell.y - 1, cell.z);
            const below = neighbours(cell.x, cell.y - 1, cell.z);
            if (!mayTakeOffBuilding(target.block, below && under && { ...below, type: under.type })) return 'PROTECTED_BLOCK';
        }
        // D226: a newcomer's land on top of land is nearly always a bump left by mistake (the Worker's rule)
        if (target.kind === 'build' && !live.current.adminOn && !inActiveCommunity(target.x, target.z) && isLandBump(id!, target.y, s.wallet.built)) return 'LAND_ON_LAND';
        if (target.kind === 'build') return placementError(map, id!, target.x, target.y, target.z, blockType(id!)?.rotatable ? target.rot : 0, live.current.adminOn);
        return removalError(map, target.block.x, target.block.y, target.block.z);
    };
    /** D148: one's own block of the last minute is taken back for free (the server allows a little more, for the wait before sending) */
    const ownBuilt = useRef(new Map<number, number>());
    const revisedRemovalPrices = useRef(new Map<number, number>());
    const freeRemoval = (block: Block): boolean => {
        // a block still on its way to the server: it is only dropped
        if (isPendingId(block.id)) return true;
        const built = ownBuilt.current.get(block.id);
        if (built !== undefined) return Date.now() - built < WORLD.freeRemovalMs;
        const known = infosRef.current[block.id];
        return Boolean(known && known !== 'gone' && known.mine && Date.now() - Date.parse(known.createdAt) < WORLD.freeRemovalMs);
    };
    const isMine = (id: number): boolean => {
        if (mine.current.has(id) || ownBuilt.current.has(id)) return true;
        const known = infosRef.current[id];
        return Boolean(known && known !== 'gone' && known.mine);
    };
    /** D151: the blocks around a change as this person sees them (whose they are and in which order they were built) */
    const neighbours: NeighbourAt = (x, y, z) => {
        const b = engineRef.current?.blockAt(x, y, z);
        // a block still waiting for its answer (a pending id) is this person's own: the server will have it as theirs when the next one arrives
        return b ? { id: b.id, mine: isPendingId(b.id) || isMine(b.id) } : undefined;
    };
    /** D226: a building its author left, as far as this page has looked at the block (the server charges the plain price whatever is shown) */
    const isOpen = (block: { id: number } | undefined): boolean => {
        const known = block && !takenUp.current.has(block.id) && infosRef.current[block.id];
        return Boolean(known && known !== 'gone' && known.open);
    };
    /** the blocks whose author turned out to be back: the server refused the plain price of a build on them */
    const takenUp = useRef(new Set<number>());
    /** the block a build is priced by (core buildFactor): the wall a decoration hangs on, for anything else the block under it */
    const supportOf = (typeId: string, x: number, y: number, z: number, rot: number): Block | undefined => {
        const [dx, dz] = wallBehind(rot);
        return isWallDecor(typeId) ? engineRef.current?.blockAt(x + dx, y, z + dz) : engineRef.current?.blockAt(x, y - 1, z);
    };
    /** the price this page expects and its multiplier of the build price (null: free or admin, no multiplier shown) */
    const quoteOf = (target: Target): { price: number; factor: number | null } => {
        if (live.current.adminOn) return { price: 0, factor: null };
        if (target.kind === 'destroy') {
            const bt = blockType(target.block.type);
            if (freeRemoval(target.block)) return { price: 0, factor: null };
            if (!bt) return { price: 0, factor: null };
            const revised = revisedRemovalPrices.current.get(target.block.id);
            if (revised !== undefined) return { price: revised, factor: null };
            const kind = removalKind(target.block, isMine(target.block.id), neighbours);
            if (kind === 'foreign' && isOpen(target.block)) return { price: bt.cost, factor: 1 };
            return { price: removalPrice(bt, kind), factor: REMOVAL_FACTOR[kind] };
        }
        const bt = live.current.typeId ? blockType(live.current.typeId) : undefined;
        if (!bt) return { price: 0, factor: null };
        // D211: a cell of the community idea costs the plain price (everybody builds it together)
        const rot = bt.rotatable ? target.rot : 0;
        const factor = inActiveCommunity(target.x, target.z) || isOpen(supportOf(bt.id, target.x, target.y, target.z, rot)) ? 1 : buildFactor(bt.id, target.x, target.y, target.z, rot, neighbours);
        return { price: buildPrice(bt) * factor, factor };
    };
    return { targetOf, refusal, isMine, supportOf, quoteOf, ownBuilt, revisedRemovalPrices, takenUp };
}
