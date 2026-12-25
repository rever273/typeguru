/** The main choices: the typing layout, the language of the interface, the theme and the keyboard shortcuts. */
import { useTranslation } from 'react-i18next';
import { TypingSwitch } from '../../components/typingLanguages';
import { Flag } from '../../components/Flag';
import { LANGUAGES, setLanguage } from '../../i18n';
import { THEMES } from '../../components/theme';
import { Title, type Draft } from './controls';
import { HotkeySettings } from './HotkeySettings';
import type { Theme } from '../../components/theme';

export function MainSettings({
    draft,
    set,
    theme,
    setTheme,
}: {
    draft: Draft;
    set: (change: Partial<Draft>) => void;
    theme: Theme;
    setTheme: (theme: Theme) => void;
}) {
    const { t, i18n } = useTranslation();
    return (
        <div className="card settings-card">
            <Title icon="pi-sliders-h" text={t('settings.main')} />
            <div className="settings-fields settings-fields-main">
                <div className="settings-main-field">
                    <span className="settings-label"><i className="pi pi-keyboard" aria-hidden="true" /> {t('settings.typingLanguage')}</span>
                    <TypingSwitch
                        value={draft.typingLanguage}
                        onChange={(typingLanguage) => set({ typingLanguage, typingLanguageAuto: false })}
                        label={t('settings.typingLanguage')}
                        group="set-layout"
                    />
                    <p className="muted small">{t('settings.layoutHelp')}</p>
                </div>
                <div className="settings-main-field">
                    <span className="settings-label"><i className="pi pi-language" aria-hidden="true" /> {t('language.label')}</span>
                    <div className="segmented interface-switch" role="radiogroup" aria-label={t('language.label')}>
                        {LANGUAGES.map((language) => (
                            <label key={language.code} className={i18n.language === language.code ? 'on' : ''} lang={language.code}>
                                <input type="radio" name="set-interface-language" checked={i18n.language === language.code} onChange={() => setLanguage(language.code)} data-testid={`set-interface-${language.code}`} />
                                <Flag code={language.flag} decorative /> {language.name}
                            </label>
                        ))}
                    </div>
                </div>
                <div className="settings-main-field">
                    <span className="settings-label"><i className="pi pi-theme-switch" aria-hidden="true" /> {t('settings.theme')}</span>
                    <div className="segmented" role="radiogroup" aria-label={t('settings.theme')}>
                        {THEMES.map((option) => (
                            <label key={option} className={theme === option ? 'on' : ''}>
                                <input type="radio" name="set-theme" checked={theme === option} onChange={() => setTheme(option)} data-testid={`set-theme-${option}`} />
                                <i className={`pi ${option === 'dark' ? 'pi-moon' : 'pi-sun'}`} aria-hidden="true" /> {t(option === 'dark' ? 'settings.themeDark' : 'settings.themeLight')}
                            </label>
                        ))}
                    </div>
                </div>
                <HotkeySettings />
            </div>
        </div>
    );
}
