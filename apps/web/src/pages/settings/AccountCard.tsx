import { useEffect, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import * as api from '../../api';
import { errorNote, note as message, type Note } from '../../i18n/errors';
import { checkDisplayName, NO_EMAIL_DOMAIN, DISPLAY_NAME_MAX, DISPLAY_NAME_MIN } from '@typeguru/contracts';
import { Avatar, bumpAvatarVersion } from '../../components/Avatar';
import { stripAvatarMetadata } from '../../components/avatarImage';
import { Title } from './controls';


/** Resize locally, discard metadata, and store a small JPEG without an editing step. */
async function avatarImage(file: File): Promise<string> {
    if (!file.type.startsWith('image/') || file.size > 1024 * 1024) throw new Error('invalid image');
    const bitmap = await createImageBitmap(file);
    try {
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, 128 / Math.max(bitmap.width, bitmap.height));
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const context = canvas.getContext('2d');
        if (!context) throw new Error('image unavailable');
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        for (const quality of [0.8, 0.6, 0.4, 0.2]) {
            const image = stripAvatarMetadata(canvas.toDataURL('image/jpeg', quality));
            if (image.length <= 24000) return image;
        }
        throw new Error('image too large');
    } finally {
        bitmap.close();
    }
}

/** The account part of the settings: a guest is told how to keep progress; an account can rename, log out and delete everything. */
export function AccountCard({ onNavigate }: { onNavigate: (path: string) => void }) {
    const [me, setMe] = useState<api.Me | null>(null);
    const [name, setName] = useState('');
    const [note, setNote] = useState<Note | null>(null);
    const { t } = useTranslation();
    const [confirming, setConfirming] = useState(false);
    const [word, setWord] = useState('');
    const [busy, setBusy] = useState(false);
    // the hint on the name field is for those who have not renamed themselves yet (remembered in this browser)
    const [nameChosen, setNameChosen] = useState(() => {
        try {
            return localStorage.getItem('tg_name_chosen') === '1';
        } catch {
            return false;
        }
    });

    useEffect(() => {
        api.fetchMe()
            .then((m) => {
                setMe(m);
                setName(m.user?.name ?? '');
            })
            .catch(() => undefined);
    }, []);
    if (!me) return null;
    if (!me.user) {
        return (
            <div className="card settings-card" data-testid="account-card">
                <Title icon="pi-user" text={t('settings.account')} />
                <p className="muted small">{t('settings.guest')}</p>
                <p>
                    <a
                        className="btn btn-primary"
                        href="/login"
                        onClick={(e) => {
                            e.preventDefault();
                            onNavigate('/login');
                        }}
                    >
                        <i className="pi pi-sign-in" aria-hidden="true" /> {t('common.logIn')}
                    </a>
                </p>
            </div>
        );
    }
    const nameHint = nameChosen ? undefined : t('settings.nameHint');
    const checked = checkDisplayName(name);
    const changed = checked.ok && checked.name !== me.user.name;
    const save = () => {
        if (!checked.ok) return;
        setBusy(true);
        api.saveDisplayName(checked.name)
            .then((r) => {
                setName(r.name);
                try {
                    localStorage.setItem('tg_name_chosen', '1');
                } catch {
                    /* unavailable: the hint shows again next time */
                }
                setNameChosen(true);
                setMe((m) => (m?.user ? { ...m, user: { ...m.user, name: r.name } } : m));
                setNote(message('settings.nameSaved'));
                api.announceAuth();
            })
            .catch((e) => setNote(errorNote(e)))
            .finally(() => setBusy(false));
    };
    const updateAvatar = async (file: File | null) => {
        setBusy(true);
        setNote(null);
        try {
            const image = file ? await avatarImage(file) : null;
            const result = await api.saveAvatar(image);
            setMe((m) => (m?.user ? { ...m, user: { ...m.user, hasAvatar: result.hasAvatar } } : m));
            bumpAvatarVersion();
            api.announceAuth();
        } catch (e) {
            setNote(file && !(e instanceof api.ApiRequestError) ? message('settings.avatarError') : errorNote(e));
        } finally {
            setBusy(false);
        }
    };
    const toggleCountry = (show: boolean) => {
        setBusy(true);
        api.saveShowCountry(show)
            .then((r) => setMe((m) => (m?.user ? { ...m, user: { ...m.user, showCountry: r.showCountry } } : m)))
            .catch((e) => setNote(errorNote(e)))
            .finally(() => setBusy(false));
    };
    const logOut = () => {
        setBusy(true);
        api.signOut()
            .catch(() => undefined)
            .finally(() => {
                api.announceAuth();
                onNavigate('/');
            });
    };
    const remove = async () => {
        setBusy(true);
        setNote(null);
        try {
            // a big account is deleted in several steps; each one is safe to repeat
            for (let step = 0; step < 200; step++) {
                const r = await api.deleteAccountStep();
                if (r.done) {
                    api.announceAuth();
                    onNavigate('/');
                    return;
                }
            }
            setNote(message('settings.deleteSlow'));
        } catch (e) {
            setNote(errorNote(e));
        } finally {
            setBusy(false);
        }
    };
    return (
        <div className="card settings-card" data-testid="account-card">
            <Title icon="pi-user" text={t('settings.account')} />
            <div className="account-layout">
                <div className="account-profile">
                    <label htmlFor="account-display-name" className="settings-label account-label" title={nameHint}>
                        <i className="pi pi-id-card" aria-hidden="true" /> {t('settings.displayName')}{nameHint && <i className="pi pi-info-circle account-name-info" aria-hidden="true" />}
                    </label>
                    <div className="account-name-row">
                        <input
                            id="account-display-name"
                            className="ym-disable-keys"
                            title={nameHint}
                            type="text"
                            value={name}
                            onChange={(e) => {
                                setName(e.target.value);
                                setNote(null);
                            }}
                            maxLength={64}
                            data-testid="display-name"
                        />
                        <button type="button" className="btn btn-primary" onClick={save} disabled={busy || !changed} data-testid="save-name">
                            <i className="pi pi-check" aria-hidden="true" /> {t('settings.saveName')}
                        </button>
                    </div>
                    <p className="muted small">{t('settings.nameHelp', { min: DISPLAY_NAME_MIN, max: DISPLAY_NAME_MAX })}</p>
                    <div className="account-avatar-row">
                        {me.user.avatarSeed && <Avatar seed={me.user.avatarSeed} size={48} hasAvatar={me.user.hasAvatar} />}
                        <label className="btn account-avatar-upload" aria-disabled={busy}>
                            <i className="pi pi-upload" aria-hidden="true" /> {t('settings.avatarUpload')}
                            <input
                                className="visually-hidden"
                                type="file"
                                accept="image/*"
                                disabled={busy}
                                onChange={(e) => {
                                    const file = e.currentTarget.files?.[0];
                                    e.currentTarget.value = '';
                                    if (file) void updateAvatar(file);
                                }}
                            />
                        </label>
                        {me.user.hasAvatar && (
                            <button type="button" className="btn" disabled={busy} onClick={() => void updateAvatar(null)}>
                                <i className="pi pi-times" aria-hidden="true" /> {t('settings.avatarRemove')}
                            </button>
                        )}
                    </div>
                    <p className="muted small">{t('settings.avatarHelp')}</p>
                    {!checked.ok && name.trim() !== '' && (
                        <p className="small" role="alert">
                            {t(`displayName.${checked.reason}`, { min: DISPLAY_NAME_MIN, max: DISPLAY_NAME_MAX })}
                        </p>
                    )}
                    <div className="account-country">
                        <label className="check">
                            <input
                                type="checkbox"
                                checked={me.user.showCountry}
                                onChange={(e) => toggleCountry(e.target.checked)}
                                disabled={busy}
                                data-testid="show-country"
                            />{' '}
                            <i className="pi pi-globe" aria-hidden="true" /> {t('settings.country')}
                        </label>
                        <p className="muted small">{t('settings.countryHelp')}</p>
                    </div>
                </div>
                <div className="account-session">
                    <p className="muted small">
                        <Trans i18nKey="settings.signedInAs" values={{ email: me.user.email.endsWith(`@${NO_EMAIL_DOMAIN}`) ? me.user.name : me.user.email }} components={{ strong: <strong /> }} />
                    </p>
                    <p>
                        <button type="button" className="btn" onClick={logOut} disabled={busy} data-testid="settings-log-out">
                            <i className="pi pi-sign-out" aria-hidden="true" /> {t('common.logOut')}
                        </button>
                    </p>
                    <div className="account-delete">
                        <p><i className="pi pi-trash" aria-hidden="true" /> {t('settings.deleteTitle')}</p>
                        <p className="muted small">{t('settings.deleteHelp')}</p>
                        {!confirming ? (
                            <p>
                                <button type="button" className="btn" onClick={() => setConfirming(true)} data-testid="delete-open">
                                    <i className="pi pi-trash" aria-hidden="true" /> {t('settings.deleteOpen')}
                                </button>
                            </p>
                        ) : (
                            <>
                                <label className="account-delete-label">
                                    {t('settings.deleteType')}
                                    <input
                                        className="ym-disable-keys"
                                        type="text"
                                        value={word}
                                        onChange={(e) => setWord(e.target.value)}
                                        autoComplete="off"
                                        data-testid="delete-word"
                                    />
                                </label>
                                <p>
                                    <button
                                        type="button"
                                        className="btn btn-primary"
                                        onClick={() => void remove()}
                                        disabled={busy || word !== 'DELETE'}
                                        data-testid="delete-confirm"
                                    >
                                        <i className="pi pi-trash" aria-hidden="true" /> {t('settings.deleteConfirm')}
                                    </button>{' '}
                                    <button
                                        type="button"
                                        className="btn"
                                        onClick={() => {
                                            setConfirming(false);
                                            setWord('');
                                        }}
                                        disabled={busy}
                                    >
                                        <i className="pi pi-times" aria-hidden="true" /> {t('common.cancel')}
                                    </button>
                                </p>
                            </>
                        )}
                    </div>
                </div>
            </div>
            {note && (
                <p className="muted small" role="status">
                    {note.text()}
                </p>
            )}
        </div>
    );
}

