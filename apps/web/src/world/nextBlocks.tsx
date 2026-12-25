import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { blockType } from '@typeguru/core';
import { blockColor } from '../components/blockColor';

/** D240: how many next blocks a plan offers in turn */
export const NEXT_CHOICES = 5;
/** how many missing blocks are looked at for them (the look repeats every second) */
const LOOKS = 400;

type Cell = { x: number; y: number; z: number; type: string };
export const cellOf = (b: Cell): string => `${b.x},${b.y},${b.z}`;

/**
 * Up to NEXT_CHOICES blocks from `ordered` (best first) that `fits` lets stand now: a different material each time while there is one, then
 * more cells of the same ones. Somebody who cannot find one block is offered another, not the same one a cell farther.
 */
export function nextChoices<T extends Cell>(ordered: readonly T[], fits: (b: T) => boolean): T[] {
    const fresh: T[] = [];
    const again: T[] = [];
    const types = new Set<string>();
    let looks = 0;
    for (const b of ordered) {
        if (fresh.length >= NEXT_CHOICES || looks >= LOOKS) break;
        const known = types.has(b.type);
        if (known && again.length >= NEXT_CHOICES) continue;
        looks++;
        if (!fits(b)) continue;
        types.add(b.type);
        (known ? again : fresh).push(b);
    }
    return [...fresh, ...again].slice(0, NEXT_CHOICES);
}

/** the choice shown: it stays while its cell is still to be filled, then the first one is shown again */
export function useNextChoice<T extends Cell>(choices: readonly T[]): { chosen: T | null; at: number; another: () => void } {
    const [key, setKey] = useState<string | null>(null);
    const at = Math.max(0, choices.findIndex((b) => cellOf(b) === key));
    return {
        chosen: choices[at] ?? null,
        at,
        another: () => {
            const next = choices[(at + 1) % choices.length];
            if (next) setKey(cellOf(next));
        },
    };
}

/**
 * The next step of a plan's panel. The buttons come first, so they keep their places when the block changes: "Show me", "Next:", the material's
 * name (a click finds it in the palette); the line below says where it goes, or what else is to be done.
 */
export function NextStepLine({ at, count, onNext, onShow, material, type, onMaterial, children }: { at: number; count: number; onNext: () => void; onShow?: () => void; material?: string; /** the material's block, for the colour of its name */ type?: string; onMaterial: (label: string) => void; children: ReactNode }) {
    const { t } = useTranslation();
    return (
        <div className="world-guide-next">
            <div className="world-guide-next-row">
                {onShow && (
                    <button type="button" className="btn" onClick={onShow}>
                        {t('world.guide.show')}
                    </button>
                )}
                <NextLabel at={at} count={count} onNext={onNext} />
                {material && (
                    <button type="button" className="world-guide-material block-name" style={blockColor(type && blockType(type)?.color)} title={`${material}: ${t('world.guide.findMaterial')}`} onClick={() => onMaterial(material)}>
                        {material}
                    </button>
                )}
            </div>
            <div className="world-guide-next-hint" role="status" aria-live="polite">
                {material && <span className="visually-hidden">{material}: </span>}
                {children}
            </div>
        </div>
    );
}

/** "Next:" with more than one choice a button that shows another one */
function NextLabel({ at, count, onNext }: { at: number; count: number; onNext: () => void }) {
    const { t } = useTranslation();
    if (count < 2) return <strong>{t('world.guide.next')}</strong>;
    return (
        <button type="button" className="world-guide-another" onClick={onNext} title={t('world.guide.another')}>
            <i className="pi pi-refresh" aria-hidden="true" /> {t('world.guide.next')} <small>{at + 1}/{count}</small>
        </button>
    );
}
