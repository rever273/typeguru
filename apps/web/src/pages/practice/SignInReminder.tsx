/** The notices over the lesson that ask a guest to sign in and keep the progress. */
import { useTranslation } from 'react-i18next';
import { currentLocale } from '../../i18n';

/** the lessons, and the XP and level once they are read: what the guest would lose, in their own figures */
export interface GuestRisk {
    lessons: number;
    xp?: number;
    level?: number;
}

/** `risk`: the plain warning; without it, the softer reminder after the 5th and 10th lesson */
export function SignInReminder({
    risk,
    onNavigate,
    onClose,
}: {
    risk: GuestRisk | null;
    onNavigate: (path: string) => void;
    onClose: () => void;
}) {
    const { t } = useTranslation();
    if (risk != null)
        return (
            <div className="notice notice-warning small sign-in-reminder" role="status" data-testid="guest-risk">
                <span>
                    <i className="pi pi-exclamation-triangle" aria-hidden="true" /> {risk.xp != null && risk.level != null
                        ? t('practice.riskReminderXp', { xp: risk.xp.toLocaleString(currentLocale()), level: risk.level })
                        : t('practice.riskReminder')}
                </span>{' '}
                <a
                    className="btn btn-primary"
                    href="/login"
                    onClick={(e) => {
                        e.preventDefault();
                        onNavigate('/login');
                    }}
                >
                    {t('common.logIn')}
                </a>{' '}
                <button type="button" className="btn" onClick={onClose}>
                    {t('practice.notNow')}
                </button>
            </div>
        );
    return (
        <div className="notice notice-info small sign-in-reminder" role="status" data-testid="sign-in-reminder">
            <span>{t('practice.reminder')}</span>{' '}
            <a
                className="btn btn-primary"
                href="/login"
                onClick={(e) => {
                    e.preventDefault();
                    onNavigate('/login');
                }}
            >
                {t('common.logIn')}
            </a>{' '}
            <button type="button" className="btn" onClick={onClose}>
                {t('practice.notNow')}
            </button>
        </div>
    );
}
