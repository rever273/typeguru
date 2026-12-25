import { Fragment, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { isSpecial, isUnlocked, letterPayment, type BLOCK_TYPES, type UnlockProgress } from '@typeguru/core';
import { lockShort } from '../locks';
import type { Mode } from '../worldPageConfig';

/** the palette's block cards: the picture, the name and the price in points, in album letters (D191) or as a lock */
export function WorldBlockGrid({ box, shown, headings, typeId, mode, icons, name, fmt, balance, progress, adminOn, albumHave, onPick }: {
    box: RefObject<HTMLDivElement | null>;
    shown: ReadonlyArray<(typeof BLOCK_TYPES)[number]>;
    /** the headings inside a tab are shown */
    headings: boolean;
    typeId: string | null;
    mode: Mode;
    icons: Record<string, string>;
    name: (id: string) => string;
    fmt: (n: number) => string;
    balance: number;
    progress: UnlockProgress;
    adminOn: boolean;
    albumHave: Record<string, number>;
    onPick: (id: string) => void;
}) {
    const { t } = useTranslation();
    return (
    <div className="world-grid" ref={box} role="listbox" aria-label={t('world.blocksLabel')}>
        {shown.map((b, i) => (
            <Fragment key={b.id}>
                {/* D199: the headings inside a tab (a plant for a room or for outside, wall pieces and furniture) */}
                {b.sub && headings && (b.sub !== shown[i - 1]?.sub || b.tab !== shown[i - 1]?.tab) && (
                    <div className="world-subcat" role="presentation">
                        {t(`world.sub.${b.sub}`)}
                    </div>
                )}
                <button
                    type="button"
                    role="option"
                    aria-selected={b.id === typeId}
                    className={`world-card${b.theme ? ` world-card-theme-${b.theme}` : ''}${b.id === typeId && mode === 'build' ? ' on' : ''}${!adminOn && ((isSpecial(b) && !isUnlocked(b, progress)) || (b.letters && !letterPayment(albumHave, b.letters))) ? ' locked' : ''}`}
                    onClick={() => onPick(b.id)}
                    data-testid={`block-${b.id}`}
                    data-block={b.id}
                >
                    {icons[b.id] ? <img src={icons[b.id]} alt="" /> : <span className="world-icon-empty" />}
                    {b.theme && <span className="world-card-theme" title={t(`world.theme.${b.theme}`)} aria-label={t(`world.theme.${b.theme}`)} />}
                    <span className="world-card-name">{name(b.id)}</span>
                    {b.letters ? (
                        // D191: the letters it costs, in their own colour; how many different ones is in the hint
                        <span
                            className={`world-card-price world-card-letters${adminOn || letterPayment(albumHave, b.letters) ? '' : ' short'}`}
                            title={t('world.rare.price', { total: fmt(b.letters.total), kinds: fmt(b.letters.kinds) })}
                        >
                            {fmt(b.letters.total)}
                        </span>
                    ) : isSpecial(b) && !adminOn && !isUnlocked(b, progress) ? (
                        <span className="world-card-price world-card-lock">
                            <i className="pi pi-lock" aria-hidden="true" /> {(({ key, values }) => t(key, values))(lockShort(b, fmt))}
                        </span>
                    ) : (
                        <span className={`world-card-price${balance < b.cost ? ' short' : ''}`}>{fmt(b.cost)}</span>
                    )}
                </button>
            </Fragment>
        ))}
        {shown.length === 0 && <p className="muted">{t('world.searchEmpty')}</p>}
    </div>
    );
}
