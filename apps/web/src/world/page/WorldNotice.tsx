import { useTranslation } from 'react-i18next';
import type { Notice } from '../worldPageConfig';

/** the message over the map, with the button it offers (practise, log in, an idea to look at) */
export function WorldNotice({ notice, onIdea, onPractice, onNavigate, onClose }: { notice: Notice; onIdea: (id: string) => void; onPractice: () => void; onNavigate: (path: string) => void; onClose: () => void }) {
    const { t } = useTranslation();
    return (
        <div data-testid={notice.idea ? 'world-ideas-notice' : undefined} className={`world-notice ${notice.tone}`} role="status" aria-live="polite">
            <span>{t(notice.key, notice.values ?? {})}</span>
            {notice.idea && (
                <button type="button" className="btn btn-primary" onClick={() => onIdea(notice.idea!)}>{t('world.goal.open')}</button>
            )}
            {notice.practice && (
                <button type="button" className="btn btn-primary" onClick={onPractice}>
                    {t('world.practice')}
                </button>
            )}
            {notice.login && (
                <button type="button" className="btn btn-primary" onClick={() => onNavigate('/login')}>
                    {t('common.logIn')}
                </button>
            )}
            <button type="button" className="world-notice-close" onClick={onClose} aria-label={t('world.close')}>
                &times;
            </button>
        </div>
    );
}
