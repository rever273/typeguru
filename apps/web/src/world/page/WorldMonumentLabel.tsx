import type { RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import type { CommunityStatus } from '@typeguru/contracts';

/** D168: the floating frame over the shared monument being built: its name and progress (the page moves it with the view) */
export function WorldMonumentLabel({ monument, label }: { monument: NonNullable<CommunityStatus['active']>; label: RefObject<HTMLDivElement | null> }) {
    const { t } = useTranslation();
    return (
        <div className="world-monument" ref={label} aria-hidden="true">
            <span className="world-monument-name">{t('community.title')}</span>
            <span className="world-monument-bar">
                <span style={{ width: `${Math.min(100, (monument.placed / monument.total) * 100)}%` }} />
            </span>
            <span className="world-monument-pct">{((monument.placed / monument.total) * 100).toFixed(2)}%</span>
        </div>
    );
}
