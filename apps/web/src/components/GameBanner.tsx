import { useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { followGameBanner, gameBannerShown, hideGameBanner } from './gameBannerState';
import { useSteady } from './useSteady';

const NAME = 'Black Resonance: Obelisk Siege';
/** utm_*: Steam counts the visits that came from here; nothing is measured on this site */
const STEAM = 'https://store.steampowered.com/app/4592880/Black_Resonance_Obelisk_Siege?utm_source=typeguru&utm_medium=banner';

/**
 * D276: the owner's own game, under the strips of the practice page and only while an administrator keeps it switched on (Settings),
 * for people with three finished lessons. Its
 * picture is the capsule of the store built of cubes that come loose towards the text (docs/internal/data/scripts/game-banner.mjs; the files
 * are private content, private/public/media). It stands still until the pointer comes, and one click sends it away for good.
 */
export function GameBanner() {
    const { t } = useTranslation();
    const shown = useSyncExternalStore(followGameBanner, gameBannerShown, () => false);
    const [banner, setBanner] = useState<HTMLElement | null>(null);
    const [noPicture, setNoPicture] = useState(false);
    const steady = useSteady(banner, false);
    if (!shown) return null;
    return (
        <aside ref={setBanner} className={`game-banner${steady ? '' : ' game-banner-settling'}${noPicture ? ' game-banner-plain' : ''}`} aria-label={NAME} data-testid="game-banner">
            {!noPicture && (
                <div className="game-banner-art" aria-hidden="true">
                    <img src="/media/game-banner.webp" alt="" width={1080} height={360} onError={() => setNoPicture(true)} />
                    <img src="/media/game-banner-loose.webp" alt="" width={1080} height={360} className="game-banner-loose" />
                    <span className="game-banner-glow" />
                </div>
            )}
            <div className="game-banner-text">
                <strong>{t('gameBanner.title')}</strong>
                {noPicture && <span>{NAME}</span>}
                <p>{t('gameBanner.text')}</p>
                <div className="game-banner-actions">
                    <a
                        className="btn btn-sm game-banner-open"
                        href={STEAM}
                        target="_blank"
                        rel="noopener"
                        aria-label={`${NAME}: ${t('gameBanner.open')}`}
                        // a clicked link keeps the focus, and Enter typed in the next lesson would open the store again
                        onClick={(e) => e.detail > 0 && e.currentTarget.blur()}
                    >
                        {t('gameBanner.open')} <i className="pi pi-external-link" aria-hidden="true" />
                    </a>
                    <button type="button" className="game-banner-hide" onClick={hideGameBanner}>
                        {t('gameBanner.hide')}
                    </button>
                </div>
            </div>
        </aside>
    );
}
