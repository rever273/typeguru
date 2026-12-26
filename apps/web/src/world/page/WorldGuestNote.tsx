import { useTranslation } from 'react-i18next';
import type { WorldWallet } from '@typeguru/contracts';
import { CARE } from '@typeguru/core';

/** owner (2026-12-19): a guest with fewer points than this is sent to practise first instead of being shown the placements left */
export const GUEST_PRACTICE_BELOW = 20;

/** the note at the top for somebody without an account: the placements left, or the way to the first points */
export function WorldGuestNote({ remaining, wallet, fmt, onPractice, onNavigate }: { remaining: number; wallet: WorldWallet; fmt: (n: number) => string; onPractice: () => void; onNavigate: (path: string) => void }) {
    const { t } = useTranslation();
    return (
        <div className="world-guest">
            {/* owner (2026-12-19): with too few points to build, say how to get them before a block is chosen in vain */}
            {remaining && wallet.balance < GUEST_PRACTICE_BELOW ? (
                <>
                    <span>{t('world.guestPractice')}</span>
                    <button type="button" className="btn btn-primary world-guest-practice" onClick={onPractice}>
                        <i className="pi pi-keyboard" aria-hidden="true" /> {t('world.practice')}
                    </button>
                </>
            ) : (
                <>
                    <span>{remaining ? t('world.guestBlocks', { n: fmt(remaining) }) : t('world.guestLimit')}{wallet.built > 0 && <> {t('world.guestKeep', { n: CARE.guestDays })}</>}</span>
                    <button type="button" className="btn btn-primary" onClick={() => onNavigate('/login')}>
                        {t('common.logIn')}
                    </button>
                </>
            )}
        </div>
    );
}
