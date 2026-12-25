import { useTranslation } from 'react-i18next';

/** the first switch to destroying explains its price and limits once */
export function WorldDestroyWarning({ limit, solid, onAccept, onCancel }: { limit: number; solid: number; onAccept: () => void; onCancel: () => void }) {
    const { t } = useTranslation();
    return (
        <div className="world-warn" role="alertdialog" aria-label={t('world.destroyWarnTitle')}>
            <strong>{t('world.destroyWarnTitle')}</strong>
            <p>{t('world.destroyWarnText', { limit, solid })}</p>
            <div>
                <button
                    type="button"
                    className="btn btn-danger"
                    onClick={onAccept}
                >
                    {t('world.gotIt')}
                </button>
                <button
                    type="button"
                    className="btn"
                    onClick={onCancel}
                >
                    {t('common.cancel')}
                </button>
            </div>
        </div>
    );
}

/** D151: after a person's very first block, a word about points and about other people's buildings */
export function WorldFirstBlock({ onClose }: { onClose: () => void }) {
    const { t } = useTranslation();
    return (
        <div className="world-warn world-first" role="alertdialog" aria-label={t('world.firstBlock.title')}>
            <strong>{t('world.firstBlock.title')}</strong>
            <p>{t('world.firstBlock.points')}</p>
            <p>{t('world.firstBlock.respect')}</p>
            <div>
                <button type="button" className="btn btn-primary" onClick={onClose}>
                    {t('world.gotIt')}
                </button>
            </div>
        </div>
    );
}
