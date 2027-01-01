import { useTranslation } from 'react-i18next';
import { useTheme } from '../components/useTheme';
import { AccountCard } from './settings/AccountCard';
import { SettingsDisplay } from './settings/SettingsDisplay';
import type { Draft } from './settings/controls';
import { GoalSettings } from './settings/GoalSettings';
import { MainSettings } from './settings/MainSettings';
import { SiteAdmin } from './settings/SiteAdmin';
import { TextSettings } from './settings/TextSettings';
import { useSavedSettings } from './settings/useSavedSettings';

/** The typing settings. A guest can change them; every change is saved at once (no Save button). */
export function Settings({ onNavigate }: { onNavigate: (path: string) => void }) {
    const { t } = useTranslation();
    const [theme, setTheme] = useTheme();
    const { draft, setDraft, alphabet, progress, msg, setMsg, retry } = useSavedSettings();

    if (!draft)
        return (
            <section className="card">
                {msg?.text() ?? t('settings.loading')}{' '}
                {msg && (
                    <button type="button" className="btn" onClick={retry}>
                        {t('common.tryAgain')}
                    </button>
                )}
            </section>
        );
    const set = (change: Partial<Draft>) => setDraft((d) => d && { ...d, ...change });
    const complete = alphabet[draft.typingLanguage] ?? false;

    return (
        <section aria-label={t('nav.settings')} className="settings-page ym-hide-content">
            <MainSettings draft={draft} set={set} theme={theme} setTheme={setTheme} />
            <GoalSettings draft={draft} set={set} setDraft={setDraft} complete={complete} />
            <TextSettings draft={draft} set={set} setMsg={setMsg} />
            <SettingsDisplay draft={draft} set={set} theme={theme} progress={progress[draft.typingLanguage]} />
            <AccountCard onNavigate={onNavigate} />
            <SiteAdmin />
            {msg && (
                <p className="muted small" role="status">
                    {msg.text()}
                </p>
            )}
        </section>
    );
}
