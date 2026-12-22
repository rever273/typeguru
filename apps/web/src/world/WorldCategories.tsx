import { useTranslation } from 'react-i18next';
import { PALETTE_GROUPS, type PaletteTab } from '@typeguru/core';
import { useDragScroll } from './useDragScroll';
import { TAB_ICONS } from './worldPageConfig';

/** the palette's tabs: All, then the tabs of each group (D199); none is marked while a search is typed */
export function WorldCategories({ category, searching, onPick }: { category: PaletteTab | 'all'; searching: boolean; onPick: (c: PaletteTab | 'all') => void }) {
    const { t } = useTranslation();
    // in a low window the tabs are one row that scrolls sideways (08-world.css)
    const row = useDragScroll<HTMLDivElement>();
    return (
        <div className="world-cats" ref={row}>
            <button
                type="button"
                className={`world-cat world-cat-all${category === 'all' && !searching ? ' on' : ''}`}
                onClick={() => onPick('all')}
            >
                <i className={`pi ${TAB_ICONS.all}`} aria-hidden="true" /> {t('world.cat.all')}
            </button>
            {PALETTE_GROUPS.map(({ group: g, tabs }) => (
                <div key={g} className="world-cat-group" role="group" aria-label={t(`world.group.${g}`)}>
                    <span className="world-cat-group-name">{t(`world.group.${g}`)}</span>
                    <div className="world-cat-row">
                        {tabs.map((c) => (
                            <button
                                key={c}
                                type="button"
                                className={`world-cat${category === c && !searching ? ' on' : ''}`}
                                onClick={() => onPick(c)}
                            >
                                <i className={`pi ${TAB_ICONS[c]}`} aria-hidden="true" /> {t(`world.tab.${c}`)}
                            </button>
                        ))}
                    </div>
                </div>
            ))}
        </div>
    );
}
