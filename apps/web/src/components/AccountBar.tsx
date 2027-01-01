import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import * as api from '../api';
import { BACKOFF_MS } from '../queue/resultQueue';
import type { Me } from '../api';
import { Avatar } from './Avatar';
import { usePopover } from './usePopover';
import { LoadingRing } from './PracticeLoading';
import { useTheme } from './useTheme';

/**
 * The account corner of the header: "Log in" for a guest; for an account its avatar and name (they open Settings) and an arrow
 * whose menu holds "Log out".
 */
export function AccountBar({ onNavigate }: { onNavigate: (path: string) => void }) {
    const [me, setMe] = useState<Me | null>(null);
    const [busy, setBusy] = useState(false);
    const { open, setOpen, toggle, root } = usePopover();
    const { t } = useTranslation();
    const [theme, setTheme] = useTheme();

    useEffect(() => {
        let off = false;
        // without an answer the header would keep its loading ring for the whole visit: ask again, each time later
        let tries = 0;
        let timer: number | undefined;
        const load = () => {
            window.clearTimeout(timer);
            api.fetchMe()
                .then((r) => {
                    tries = 0;
                    if (!off) setMe(r);
                })
                .catch(() => {
                    if (!off && tries < BACKOFF_MS.length) timer = window.setTimeout(load, BACKOFF_MS[tries++]);
                });
        };
        const renew = () => {
            tries = 0;
            load();
        };
        load();
        window.addEventListener('tg:auth', renew);
        return () => {
            off = true;
            window.clearTimeout(timer);
            window.removeEventListener('tg:auth', renew);
        };
    }, []);

    if (!me)
        return (
            <div className="account-bar" aria-hidden="true">
                <span className="hdr-button hdr-login hdr-account-loading">
                    <i className="pi pi-sign-in" /> <span>{t('common.logIn')}</span>
                    <LoadingRing />
                </span>
            </div>
        );
    const go = (path: string) => (e: React.MouseEvent) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        onNavigate(path);
    };
    if (!me.user) {
        return (
            <div className="account-bar">
                <a className="hdr-button hdr-login" href="/login" onClick={go('/login')} data-testid="log-in" aria-label={t('common.logIn')}>
                    <i className="pi pi-sign-in" aria-hidden="true" /> <span>{t('common.logIn')}</span>
                </a>
            </div>
        );
    }
    const logOut = () => {
        setBusy(true);
        setOpen(false);
        api.signOut()
            .catch(() => undefined)
            .finally(() => {
                setBusy(false);
                api.announceAuth();
                onNavigate('/');
            });
    };
    return (
        <div className="account-bar hdr-menu ym-hide-content" ref={root}>
            <a className="account-name" href="/settings" onClick={go('/settings')} title={t('account.settingsTitle')} data-testid="account-name">
                {me.user.avatarSeed ? (
                    <Avatar seed={me.user.avatarSeed} size={28} hasAvatar={me.user.hasAvatar} />
                ) : (
                    <i className="pi pi-user" aria-hidden="true" />
                )}
                <span className="account-name-text">{me.user.name}</span>
            </a>
            {open && (
                <ul className="hdr-dropdown" role="menu" aria-label={t('account.menu')}>
                    <li role="none">
                        <button type="button" role="menuitem" onClick={() => { setTheme(theme === 'dark' ? 'light' : 'dark'); setOpen(false); }} data-testid="theme-switch">
                            <i className="pi pi-theme-switch" aria-hidden="true" /> {t(theme === 'dark' ? 'settings.themeSwitchToLight' : 'settings.themeSwitchToDark')}
                        </button>
                    </li>
                    <li role="none">
                        <button type="button" role="menuitem" onClick={logOut} disabled={busy} data-testid="log-out">
                            <i className="pi pi-sign-out" aria-hidden="true" /> {t('common.logOut')}
                        </button>
                    </li>
                </ul>
            )}
            <button
                type="button"
                className="hdr-button hdr-caret-only"
                aria-haspopup="menu"
                aria-expanded={open}
                aria-label={t('account.menu')}
                title={t('account.menu')}
                onClick={toggle}
                data-testid="account-menu"
            >
                <i className="pi pi-chevron-down hdr-caret" aria-hidden="true" />
            </button>
        </div>
    );
}
