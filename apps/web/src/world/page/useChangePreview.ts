import type { RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { blockType, letterPayment } from '@typeguru/core';
import { communityHint } from '../communityView';
import type { WorldEngine } from '../engine';
import type { ChangeQuotes } from './useChangeQuotes';
import type { HoverLine, LiveView, Target } from '../worldPageConfig';

/** the change under the pointer as it is shown before the click: its ghost, the line under the map and the price beside the pointer */
export function useChangePreview({ engineRef, live, cursor, albumHaveRef, quotes: { refusal, quoteOf }, setHoverLine, setPriceTag, fmt }: {
    engineRef: RefObject<WorldEngine | null>;
    live: RefObject<LiveView>;
    cursor: RefObject<{ x: number; y: number } | null>;
    albumHaveRef: RefObject<Record<string, number>>;
    quotes: Pick<ChangeQuotes, 'refusal' | 'quoteOf'>;
    setHoverLine: (v: HoverLine | null) => void;
    setPriceTag: (v: { text: string; bad: boolean } | null) => void;
    fmt: (n: number) => string;
}) {
    const { t } = useTranslation();
    const factorText = (f: number) => (f === 0.5 ? '\u00bd' : String(f));
    const placeTag = (el: HTMLElement) => {
        const at = cursor.current;
        if (!at) return;
        el.style.transform = `translate(${at.x + 14}px, ${at.y + 14}px)`;
    };

    const preview = (target: Target | null) => {
        const engine = engineRef.current;
        if (!engine) return;
        if (!target) {
            engine.setGhost(null);
            setHoverLine(null);
            setPriceTag(null);
            return;
        }
        const why = refusal(target);
        const { price, factor } = quoteOf(target);
        // D191: a rare piece is paid with album letters (and 1 point)
        const rare = target.kind === 'build' && !live.current.adminOn ? blockType(live.current.typeId ?? '')?.letters : undefined;
        const short = (live.current.state?.wallet.balance ?? 0) < price || (!!rare && !letterPayment(albumHaveRef.current, rare));
        // D151: the real price at the pointer, the multiplier in brackets (an admin's change shows "admin")
        setPriceTag(
            why || !cursor.current
                ? null
                : rare
                  ? { text: t('world.rare.tag', { total: fmt(rare.total) }), bad: short }
                  : { text: `${fmt(price)}${live.current.adminOn ? ' (admin)' : factor !== null ? ` (\u00d7${factorText(factor)})` : ''}`, bad: short },
        );
        if (target.kind === 'build') {
            engine.setGhost({
                x: target.x,
                y: target.y,
                z: target.z,
                type: live.current.typeId ?? undefined,
                rot: target.rot,
                tone: why || short ? 'bad' : 'ok',
            });
            setHoverLine(
                why
                    ? why === 'COMMUNITY_BLUEPRINT'
                        ? communityHint(target.x, target.y, target.z, t)
                        : { key: `world.errors.${why}`, bad: true, at: [target.x, target.y, target.z] }
                    : rare
                      ? {
                            key: 'world.hover.buildLetters',
                            values: { name: t(`worldBlocks.${live.current.typeId ?? ''}`), total: fmt(rare.total), kinds: fmt(rare.kinds), x: target.x, y: target.y, z: target.z },
                            bad: short,
                        }
                      : {
                          key: 'world.hover.build',
                          values: { name: t(`worldBlocks.${live.current.typeId ?? ''}`), price: fmt(price), x: target.x, y: target.y, z: target.z },
                          bad: short,
                      },
            );
        } else {
            const b = target.block;
            engine.setGhost({ x: b.x, y: b.y, z: b.z, rot: b.rot, tone: why ? 'bad' : 'destroy' });
            setHoverLine(
                why
                    ? { key: `world.errors.${why}`, bad: true, at: [b.x, b.y, b.z] }
                    : price === 0
                      ? { key: 'world.hover.destroyFree', values: { name: t(`worldBlocks.${b.type}`), x: b.x, y: b.y, z: b.z }, bad: false }
                      : { key: 'world.hover.destroy', values: { name: t(`worldBlocks.${b.type}`), price: fmt(price), x: b.x, y: b.y, z: b.z }, bad: true },
            );
        }
    };
    return { placeTag, preview };
}
