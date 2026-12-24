import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import * as api from '../api';
import { errorNote, note as message, type Note } from '../i18n/errors';
import type { TypingSettings } from '../api';
import { DEFAULT_DAILY_GOAL_MINUTES, DEFAULT_GOAL_WPM, layoutRecord, MAX_TRAINING_WPM, MIN_UNLOCK_WPM, settingsForLayout, type TrainingTargets, type TypingLanguage } from '@typeguru/contracts';
import { TypingSwitch } from '../components/typingLanguages';
import { Flag } from '../components/Flag';
import { LANGUAGES, setLanguage } from '../i18n';
import { THEMES } from '../components/theme';
import { useTheme } from '../components/useTheme';
import { sharedSettingsPath } from '../components/sharedSettings';
import { LessonTextHelp, TrainingHelp } from '../components/TrainingDialog';
import { AccountCard } from './settings/AccountCard';
import { SettingsDisplay } from './settings/SettingsDisplay';
import { Slider, Title, type Draft } from './settings/controls';
import { closingPatch, differences } from './settings/patch';


const targetsOf = (v: TypingSettings): Required<TrainingTargets> => ({
    typingKeysTargetWpm: v.typingKeysTargetWpm ?? 40,
    typingKeysGoalWpm: v.typingKeysGoalWpm ?? DEFAULT_GOAL_WPM,
    typingKeysMinAccuracy: v.typingKeysMinAccuracy ?? 95,
});

const pick = (v: TypingSettings): Draft => ({
    typingLanguage: v.typingLanguage ?? 'en',
    typingLanguageAuto: v.typingLanguageAuto ?? false,
    trainingTargets: layoutRecord((lang) => targetsOf(settingsForLayout(v, lang))),
    trainingRecommendations: v.trainingRecommendations ?? true,
    typingKeysWords: v.typingKeysWords ?? 0,
    typingKeysCapitals: v.typingKeysCapitals ?? 0,
    typingKeysPunctuation: v.typingKeysPunctuation ?? 0,
    typingKeysNumbers: v.typingKeysNumbers ?? 0,
    typingKeysPseudoPercent: v.typingKeysPseudoPercent ?? null,
    typingDailyGoalMinutes: v.typingDailyGoalMinutes ?? DEFAULT_DAILY_GOAL_MINUTES,
    typingSoundsEnabled: v.typingSoundsEnabled ?? true,
});

/** The typing settings. A guest can change them; every change is saved at once (no Save button). */
export function Settings({ onNavigate }: { onNavigate: (path: string) => void }) {
    const [saved, setSaved] = useState<Draft | null>(null);
    const [draft, setDraft] = useState<Draft | null>(null);
    const [revision, setRevision] = useState<string | null>(null);
    const [alphabet, setAlphabet] = useState<Partial<Record<TypingLanguage, boolean>>>({});
    const [saving, setSaving] = useState(false);
    const [help, setHelp] = useState(false);
    const [textHelp, setTextHelp] = useState(false);
    const [msg, setMsg] = useState<Note | null>(null);
    const { t, i18n } = useTranslation();
    const [theme, setTheme] = useTheme();

    useEffect(() => {
        api.fetchPracticeSettings()
            .then((s) => {
                const values = pick(s.values);
                setSaved(values);
                setDraft(values);
                setRevision(s.revision ?? null);
                if (s.alphabetComplete) setAlphabet(s.alphabetComplete);
            })
            .catch((e) => setMsg(errorNote(e)));
    }, []);

    // leaving the page (or closing the tab) within the pause below, or while the last change is being saved, must not lose the newest one
    const sent = useRef<Draft | null>(null);
    const latest = useRef({ saved, draft, revision, saving });
    useLayoutEffect(() => {
        latest.current = { saved, draft, revision, saving };
    });
    useLayoutEffect(() => {
        const flush = () => {
            const now = latest.current;
            if (!now.saved || !now.draft || now.draft === sent.current) return;
            // a slider moved back while its first move is still being saved: the difference is from what is on its way
            const patch = differences(now.saving && sent.current ? sent.current : now.saved, now.draft);
            if (!Object.keys(patch).length) return;
            sent.current = now.draft;
            api.changePracticeSettings(now.revision, patch).catch(() => undefined);
        };
        const close = () => {
            const now = latest.current;
            const patch = now.saved && now.draft ? closingPatch(now.saved, sent.current, now.draft) : {};
            if (Object.keys(patch).length) api.saveLastPracticeSettings(patch).catch(() => undefined);
        };
        window.addEventListener('pagehide', close);
        return () => {
            flush();
            // the last change may still wait for the one before it: until both are saved, a closing tab sends it as above
            void api.settingsSaved().then(() => window.removeEventListener('pagehide', close));
        };
    }, []);

    // a short pause lets a dragged slider settle first
    useEffect(() => {
        if (!draft || !saved || saving) return;
        const patch = differences(saved, draft);
        if (!Object.keys(patch).length) return;
        const timer = window.setTimeout(() => {
            setSaving(true);
            sent.current = draft;
            api.changePracticeSettings(revision, patch)
                .then((s) => {
                    const values = pick(s.values);
                    setRevision(s.revision ?? null);
                    setSaved(values);
                    setDraft((now) => (now === draft ? values : now));
                    setMsg(message('settings.saved'));
                })
                .catch(async (e) => {
                    setDraft((now) => (now === draft ? saved : now));
                    setMsg(errorNote(e));
                    if (!(e instanceof api.ApiRequestError) || e.status !== 409) return;
                    const current = await api.fetchPracticeSettings().catch(() => null);
                    if (!current) return;
                    const values = pick(current.values);
                    setRevision(current.revision ?? null);
                    setSaved(values);
                    setDraft(values);
                    if (current.alphabetComplete) setAlphabet(current.alphabetComplete);
                })
                .finally(() => setSaving(false));
        }, 500);
        return () => window.clearTimeout(timer);
    }, [draft, saved, revision, saving]);

    if (!draft) return <section className="card">{msg?.text() ?? t('settings.loading')}</section>;
    const set = (change: Partial<Draft>) => setDraft((d) => d && { ...d, ...change });
    const setTargets = (change: TrainingTargets) =>
        setDraft((d) => d && { ...d, trainingTargets: { ...d.trainingTargets, [d.typingLanguage]: { ...d.trainingTargets[d.typingLanguage], ...change } } });
    const targets = draft.trainingTargets[draft.typingLanguage];
    const complete = alphabet[draft.typingLanguage] ?? false;
    const speed = (wpm: number) => `${wpm} WPM · ${wpm * 5} CPM`;
    const percent = (value: number) => `${value}%`;

    return (
        <section aria-label={t('nav.settings')} className="settings-page ym-hide-content">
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
                </div>
            </div>
            <div className="card settings-card">
                <div className="training-heading">
                    <Title icon="pi-chart-line" text={t('settings.goals')} />
                    <button type="button" className="btn" aria-label={t('training.helpTitle')} title={t('training.helpTitle')} onClick={() => setHelp(true)}>
                        <i className="pi pi-info-circle" aria-hidden="true" />
                    </button>
                </div>
                <div className="settings-fields">
                    {!complete && (
                        <Slider
                            icon="pi-gauge"
                            label={t('settings.target')}
                            help={t('settings.targetHelp')}
                            min={MIN_UNLOCK_WPM}
                            max={MAX_TRAINING_WPM}
                            value={targets.typingKeysTargetWpm}
                            shown={speed(targets.typingKeysTargetWpm)}
                            onChange={(v) => setTargets({ typingKeysTargetWpm: v })}
                            testId="set-typing-keys-target"
                        />
                    )}
                    <Slider
                        icon="pi-flag"
                        label={t('settings.goal')}
                        help={t('settings.goalHelp')}
                        min={20}
                        max={MAX_TRAINING_WPM}
                        value={targets.typingKeysGoalWpm}
                        shown={speed(targets.typingKeysGoalWpm)}
                        onChange={(v) => setTargets({ typingKeysGoalWpm: v })}
                        testId="set-typing-keys-goal"
                    />
                    <Slider
                        icon="pi-bullseye"
                        label={t('settings.accuracy')}
                        help={t('settings.accuracyHelp')}
                        min={80}
                        max={100}
                        value={targets.typingKeysMinAccuracy}
                        shown={percent(targets.typingKeysMinAccuracy)}
                        onChange={(v) => setTargets({ typingKeysMinAccuracy: v })}
                        testId="set-typing-keys-accuracy"
                    />
                </div>
                <label className="check">
                    <input
                        type="checkbox"
                        checked={draft.trainingRecommendations}
                        onChange={(event) => set({ trainingRecommendations: event.target.checked })}
                        data-testid="set-training-recommendations"
                    />{' '}
                    <i className="pi pi-lightbulb" aria-hidden="true" /> {t('training.title')}
                </label>
                {help && <TrainingHelp complete={complete} close={() => setHelp(false)} />}
            </div>
            <div className="card settings-card">
                <div className="training-heading">
                    <Title icon="pi-file-edit" text={t('settings.text')} />
                    <button type="button" className="btn" aria-label={t('settings.textHelpTitle')} title={t('settings.textHelpTitle')} onClick={() => setTextHelp(true)} data-testid="text-help">
                        <i className="pi pi-info-circle" aria-hidden="true" />
                    </button>
                    <button
                        type="button"
                        className="btn"
                        aria-label={t('settings.shareText')}
                        title={t('settings.shareText')}
                        data-testid="share-settings"
                        onClick={() => {
                            const link = window.location.origin + sharedSettingsPath({ words: draft.typingKeysWords, capitals: draft.typingKeysCapitals, punctuation: draft.typingKeysPunctuation, numbers: draft.typingKeysNumbers });
                            navigator.clipboard.writeText(link).then(() => setMsg(message('settings.shareCopied')), (e) => setMsg(errorNote(e)));
                        }}
                    >
                        <i className="pi pi-link" aria-hidden="true" />
                    </button>
                </div>
                <div className="settings-fields settings-fields-text">
                    <Slider
                        icon="pi-plus-circle"
                        label={t('settings.words')}
                        help={t('settings.wordsHelp')}
                        min={0}
                        max={300}
                        step={10}
                        value={draft.typingKeysWords}
                        shown={`+${draft.typingKeysWords}%`}
                        onChange={(v) => set({ typingKeysWords: v })}
                        testId="set-words"
                    />
                    <Slider
                        icon="pi-arrow-up"
                        label={t('settings.capitals')}
                        help={t('settings.capitalsHelp')}
                        min={0}
                        max={100}
                        step={5}
                        value={draft.typingKeysCapitals}
                        shown={percent(draft.typingKeysCapitals)}
                        onChange={(v) => set({ typingKeysCapitals: v })}
                        testId="set-capitals"
                    />
                    <Slider
                        icon="pi-exclamation-circle"
                        label={t('settings.punctuation')}
                        help={t('settings.punctuationHelp')}
                        min={0}
                        max={100}
                        step={5}
                        value={draft.typingKeysPunctuation}
                        shown={percent(draft.typingKeysPunctuation)}
                        onChange={(v) => set({ typingKeysPunctuation: v })}
                        testId="set-punctuation"
                    />
                    <Slider
                        icon="pi-hashtag"
                        label={t('settings.numbers')}
                        help={t('settings.numbersHelp')}
                        min={0}
                        max={100}
                        step={5}
                        value={draft.typingKeysNumbers}
                        shown={percent(draft.typingKeysNumbers)}
                        onChange={(v) => set({ typingKeysNumbers: v })}
                        testId="set-numbers"
                    />
                </div>
            </div>
            {textHelp && <LessonTextHelp close={() => setTextHelp(false)} />}
            <SettingsDisplay draft={draft} set={set} theme={theme} />
            <AccountCard onNavigate={onNavigate} />
            {msg && (
                <p className="muted small" role="status">
                    {msg.text()}
                </p>
            )}
        </section>
    );
}
