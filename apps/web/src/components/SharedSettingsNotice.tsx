import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import * as api from '../api';
import { errorNote, type Note } from '../i18n/errors';
import { parseSharedSettings, sharedSettingsPatch } from './sharedSettings';

/** Settings that came in the address of the page (a link from another person). Nothing is changed until the visitor agrees. */
export function SharedSettingsNotice() {
    const { t } = useTranslation();
    const [shared, setShared] = useState(() => parseSharedSettings(window.location.search));
    const [msg, setMsg] = useState<Note | null>(null);
    const [busy, setBusy] = useState(false);
    if (!shared && !msg) return null;
    const close = () => {
        window.history.replaceState(null, '', window.location.pathname);
        setShared(null);
    };
    const apply = async () => {
        if (!shared) return;
        setBusy(true);
        try {
            const current = await api.fetchPracticeSettings();
            await api.savePracticeSettings(current.revision ?? null, sharedSettingsPatch(shared, current.values.typingLanguage ?? 'en'));
            // the page starts again, so the lesson (or the test) is made from the new settings at once
            window.history.replaceState(null, '', window.location.pathname);
            window.location.reload();
        } catch (e) {
            setMsg(errorNote(e));
        } finally {
            setBusy(false);
        }
    };
    const items = shared
        ? [
              shared.lang && `${t('settings.layout')}: ${shared.lang.toUpperCase()}`,
              shared.words !== undefined && `${t('settings.words')}: +${shared.words}%`,
              shared.capitals !== undefined && `${t('settings.capitals')}: ${shared.capitals}%`,
              shared.punctuation !== undefined && `${t('settings.punctuation')}: ${shared.punctuation}%`,
              shared.numbers !== undefined && `${t('settings.numbers')}: ${shared.numbers}%`,
              shared.target !== undefined && `${t('settings.target')}: ${shared.target} WPM`,
              shared.goal !== undefined && `${t('settings.goal')}: ${shared.goal} WPM`,
              shared.accuracy !== undefined && `${t('settings.accuracy')}: ${shared.accuracy}%`,
          ].filter(Boolean)
        : [];
    return (
        <div className="notice notice-info small" role="status" data-testid="shared-settings">
            {shared && (
                <>
                    <p>{t('settings.sharedTitle')} {items.join(' · ')}</p>
                    <button type="button" className="btn" disabled={busy} onClick={apply} data-testid="shared-settings-apply">{t('settings.sharedApply')}</button>{' '}
                    <button type="button" className="btn" disabled={busy} onClick={close}>{t('settings.sharedDismiss')}</button>
                </>
            )}
            {msg && <p>{msg.text()}</p>}
        </div>
    );
}
