import type { TFunction } from 'i18next';
import type { WorldChangeRequest } from '@typeguru/contracts';
import { blockType, buildPrice, chunkOf, destroyPrice, floatingAfter, isWallDecor, wallBehind, WORLD } from '@typeguru/core';
import { ApiRequestError } from '../../api';
import { currentLocale } from '../../i18n';
import { communityOptedOut, inActiveCommunity } from '../communityView';
import type { Block, WorldEngine } from '../engine';
import type { WorldSync } from '../sync';
import type { Notice, Target } from '../worldPageConfig';

/** a change as the server is asked for it, and what the page says and shows when it is refused */

/** the request of a build or a removal at the price shown (quotedPrice: a removal's newer one) */
export function changeRequest(target: Target, { requestId, type, rot, price, admin }: { requestId: string; type: string | null; rot: number; price: number; admin: boolean }, quotedPrice: number): Extract<WorldChangeRequest, { kind: 'build' | 'destroy' }> {
    if (target.kind === 'build') {
        const { x, y, z } = target;
        // D151: an admin change names the plain price (the server charges nothing for it)
        return { kind: 'build', body: { requestId, x, y, z, type: type!, rot, price: admin ? buildPrice(blockType(type!)!) : price, ...(admin ? { admin: true } : {}) } };
    }
    const { id: blockId, x, y, z } = target.block;
    const bt = blockType(target.block.type);
    if (admin) return { kind: 'destroy', body: { requestId, blockId, x, y, z, price: bt?.cost ?? 1, admin: true } };
    // a free removal (D148) still names the own price: the server takes it back for free, or charges that if the minute has passed
    return { kind: 'destroy', body: { requestId, blockId, x, y, z, price: quotedPrice || destroyPrice(bt!, true) } };
}

/** a lost answer is asked for once more: the same request ID replays it */
export async function withRetry<T>(send: () => Promise<T>): Promise<T> {
    try {
        return await send();
    } catch (e) {
        if (!(e instanceof ApiRequestError) || e.status !== 0) throw e;
        await new Promise((ok) => setTimeout(ok, 1500));
        return send();
    }
}

/** what a refused change is answered with */
export function refusedNotice(code: string, e: unknown, { target, price, signedIn, lock, fmt, t }: {
    target: Target;
    price: number;
    signedIn: boolean;
    /** the notice of a special piece not opened yet */
    lock: () => Notice | null;
    fmt: (n: number) => string;
    t: TFunction;
}): Notice {
    const d = (e instanceof ApiRequestError ? e.details : null) as { balance?: number; retryAt?: string; solid?: boolean; limit?: number; type?: string } | null;
    switch (code) {
        case 'NOT_ENOUGH_POINTS':
            return {
                key: 'world.notEnough',
                values: { price: fmt(price), balance: fmt(d?.balance ?? 0), missing: fmt(price - (d?.balance ?? 0)) },
                tone: 'bad',
                practice: true,
            };
        case 'DESTROY_LIMIT':
            return {
                key: d?.solid ? 'world.errors.DESTROY_LIMIT_SOLID' : 'world.errors.DESTROY_LIMIT_AT',
                values: {
                    n: fmt(d?.limit ?? 0),
                    time: d?.retryAt
                        ? new Date(d.retryAt).toLocaleString(currentLocale(), { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })
                        : '—',
                },
                tone: 'bad',
            };
        case 'COMMUNITY_BLUEPRINT':
            if (communityOptedOut()) return { key: 'world.errors.COMMUNITY_OPTED', tone: 'bad' };
            return { key: d?.type ? 'world.errors.COMMUNITY_BLUEPRINT' : 'world.errors.COMMUNITY_EMPTY', values: { name: d?.type ? t(`worldBlocks.${d.type}`) : '' }, tone: 'bad' };
        case 'CELL_OCCUPIED':
            // D211 round 4: two people placed the same blueprint cell; the other one was first (this page's block was rolled back already)
            if (target.kind === 'build' && inActiveCommunity(target.x, target.z)) return { key: 'world.errors.COMMUNITY_TAKEN', tone: 'bad' };
            break;
        case 'GUEST_BUILD_LIMIT':
            return { key: 'world.guestLimit', tone: 'info', login: true };
        case 'GUEST_FOREIGN_DESTROY':
            return { key: 'world.guestOwnOnly', tone: 'info' };
        case 'SIGN_IN_REQUIRED':
            if (!signedIn) return { key: 'world.guestPractise', tone: 'info', practice: true };
            break;
        case 'BLOCK_LOCKED':
            return lock() ?? { key: 'world.errors.BLOCK_LOCKED', tone: 'bad' };
    }
    return { key: t(`world.errors.${code}`, { defaultValue: '' }) ? `world.errors.${code}` : 'world.errors.generic', tone: 'bad' };
}

/** a removal refused (by this page or by the server): the blocks in the way flash with the light-blue frame, whichever of the three reasons it was */
export function flashBlockers(engine: WorldEngine | null, sync: WorldSync | null, block: Block, code: string): void {
    if (!engine) return;
    const { x, y, z } = block;
    if (code === 'WOULD_FLOAT') {
        const hanging = floatingAfter(
            { has: (a, b, c) => Boolean(engine.blockAt(a, b, c)) },
            x, y, z,
            (a, c) => sync?.isLoaded(chunkOf(a), chunkOf(c)) ?? true,
        );
        for (const [fx, fy, fz] of hanging) engine.flash({ x: fx, y: fy, z: fz });
    } else if (code === 'FOUNDATION_IN_USE') {
        for (let h = y + 1; h <= WORLD.maxY + 1; h++) if (engine.blockAt(x, h, z)) engine.flash({ x, y: h, z });
    } else if (code === 'HOLDS_DECOR') {
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
            const d = engine.blockAt(x + dx, y, z + dz);
            const [bx, bz] = d && isWallDecor(d.type) ? wallBehind(d.rot) : [NaN, NaN];
            if (d && bx === -dx && bz === -dz) engine.flash({ x: d.x, y: d.y, z: d.z });
        }
    }
}
