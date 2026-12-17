import { useEffect, useState, type ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import * as api from '../api';
import { errorNote, note as message, type Note } from '../i18n/errors';
import type { TypingSettings } from '../api';
import { TYPING_LANGUAGES, layoutRecord, MAX_TRAINING_WPM, MIN_UNLOCK_WPM, settingsForLayout, TRAINING_TARGET_FIELDS, type TrainingTargets, type TypingLanguage } from '@typeguru/contracts';
import { TypingSwitch } from '../components/typingLanguages';
import { Flag } from '../components/Flag';
import { LANGUAGES, setLanguage } from '../i18n';
import { THEMES } from '../components/theme';
import { useTheme } from '../components/useTheme';
import { checkDisplayName, NO_EMAIL_DOMAIN, DEFAULT_DAILY_GOAL_MINUTES, DEFAULT_GOAL_WPM, DISPLAY_NAME_MAX, DISPLAY_NAME_MIN } from '@typeguru/contracts';
import { readShowStats, saveShowStats, ShowStatsToggle } from './KeyBuilder';
import { readTypingTextSize, saveTypingTextSize, MIN_TEXT_SIZE, MAX_TEXT_SIZE } from '../components/typingTextSize';
import { readShowToasts, saveShowToasts } from '../components/cheers';
import { defaultKeyboardLayout, KEY_ZONES, readKeyZones, saveKeyZones, keyboardLayoutGroups, keyboardLayouts, keyboardViews, readKeyboardLayout, readKeyboardView, saveKeyboardLayout, saveKeyboardView, HandSample, STANDARD_LAYOUT, TypingKeyboard, type KeyboardGeometry, type KeyboardView } from '../components/TypingKeyboard';
import { KEYBOARD_SIZE_STEP, MAX_KEYBOARD_SIZE, MIN_KEYBOARD_SIZE, readKeyboardHands, readKeyboardSize, saveKeyboardHands, saveKeyboardSize } from '../components/keyboardSize';
import { DEFAULT_WORD_STYLE, readWordStyle, saveWordStyle, THEME_COLORS, type WordLook, type WordStyle } from '../components/typingWordStyle';
import { Avatar, bumpAvatarVersion } from '../components/Avatar';
import { stripAvatarMetadata } from '../components/avatarImage';
import { sharedSettingsPath } from '../components/sharedSettings';
import { TrainingHelp } from '../components/TrainingDialog';

const keyboardViewIcons: Record<KeyboardView, string> = {
    none: 'pi-keyboard-view-none',
    ansi: 'pi-keyboard',
    iso: 'pi-keyboard-view-iso',
    matrix: 'pi-keyboard-view-split',
};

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

type Draft = {
    typingLanguage: TypingLanguage;
    typingLanguageAuto: boolean;
    trainingTargets: Record<TypingLanguage, Required<TrainingTargets>>;
    trainingRecommendations: boolean;
    typingKeysWords: number;
    typingKeysCapitals: number;
    typingKeysPunctuation: number;
    typingKeysNumbers: number;
    typingKeysPseudoPercent: number | null;
    typingDailyGoalMinutes: number;
    typingSoundsEnabled: boolean;
};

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

const differences = (saved: Draft, draft: Draft): TypingSettings => {
    const { trainingTargets, ...common } = draft;
    const out: TypingSettings = Object.fromEntries(Object.entries(common).filter(([field, value]) => saved[field as keyof typeof common] !== value));
    for (const lang of TYPING_LANGUAGES) {
        const changed = TRAINING_TARGET_FIELDS.filter((field) => saved.trainingTargets[lang][field] !== trainingTargets[lang][field]);
        if (changed.length) (out.trainingTargets ??= {})[lang] = Object.fromEntries(changed.map((field) => [field, trainingTargets[lang][field]]));
    }
    return out;
};

/** one setting chosen on a scale: its name with an icon, the slider, the chosen value and a short explanation */
function Slider({
    icon,
    label,
    help,
    value,
    min,
    max,
    step = 1,
    shown,
    onChange,
    testId,
}: {
    icon: string;
    label: string;
    help: string;
    value: number;
    min: number;
    max: number;
    step?: number;
    shown: string;
    onChange: (value: number) => void;
    testId: string;
}) {
    return (
        <label>
            <span className="settings-label">
                <i className={`pi ${icon}`} aria-hidden="true" /> {label}
            </span>
            <span className="settings-range">
                <input
                    type="range"
                    min={min}
                    max={max}
                    step={step}
                    value={value}
                    aria-label={label}
                    aria-valuetext={shown}
                    onChange={(e) => onChange(Number(e.target.value))}
                    data-testid={testId}
                />
                <output>{shown}</output>
            </span>
            <span className="muted small">{help}</span>
        </label>
    );
}

/** one word kind in one short row: a sample in its own look, the colour, bold and italic */
function WordLookRow({
    label,
    look,
    themeColor,
    onChange,
    testId,
    children,
}: {
    label: string;
    look: WordLook;
    themeColor: string;
    onChange: (look: WordLook) => void;
    testId: string;
    children?: ReactNode;
}) {
    const { t } = useTranslation();
    return (
        <div className="word-style-row" data-testid={testId}>
            <span
                className="word-style-sample"
                style={{ color: look.color ?? themeColor, fontWeight: look.bold ? 600 : 400, fontStyle: look.italic ? 'italic' : 'normal' }}
            >
                {label}
            </span>
            <input
                type="color"
                value={look.color ?? themeColor}
                aria-label={`${label}: ${t('settings.styleColor')}`}
                title={t('settings.styleColor')}
                onChange={(e) => onChange({ ...look, color: e.target.value })}
            />
            <button
                type="button"
                className="btn word-style-btn"
                aria-pressed={look.bold}
                aria-label={`${label}: ${t('settings.styleBold')}`}
                title={t('settings.styleBold')}
                onClick={() => onChange({ ...look, bold: !look.bold })}
            >
                <b>B</b>
            </button>
            <button
                type="button"
                className="btn word-style-btn"
                aria-pressed={look.italic}
                aria-label={`${label}: ${t('settings.styleItalic')}`}
                title={t('settings.styleItalic')}
                onClick={() => onChange({ ...look, italic: !look.italic })}
            >
                <i>I</i>
            </button>
            {children}
        </div>
    );
}

const Title = ({ icon, text }: { icon: string; text: string }) => (
    <h4 className="settings-title">
        <i className={`pi ${icon}`} aria-hidden="true" /> {text}
    </h4>
);

/** The typing settings. A guest can change them; every change is saved at once (no Save button). */
export function Settings({ onNavigate }: { onNavigate: (path: string) => void }) {
    const [showStats, setShowStats] = useState(readShowStats);
    const [, refreshKeyboardView] = useState(0);
    const layoutName = (id: string) => t(id === STANDARD_LAYOUT ? `settings.layout_standard_${draft?.typingLanguage ?? 'en'}` : `settings.layout_${id.replace(/-/g, '_')}`);
    const [keyboardSize, setKeyboardSize] = useState(readKeyboardSize);
    const [keyboardHands, setKeyboardHands] = useState(readKeyboardHands);
    const [showToasts, setShowToasts] = useState(readShowToasts);
    const [textSize, setTextSize] = useState(readTypingTextSize);
    const [wordStyle, setWordStyle] = useState<WordStyle>(readWordStyle);
    const changeWordStyle = (next: WordStyle) => {
        saveWordStyle(next);
        setWordStyle(next);
    };
    const [saved, setSaved] = useState<Draft | null>(null);
    const [draft, setDraft] = useState<Draft | null>(null);
    const [revision, setRevision] = useState<string | null>(null);
    const [alphabet, setAlphabet] = useState<Partial<Record<TypingLanguage, boolean>>>({});
    const [saving, setSaving] = useState(false);
    const [help, setHelp] = useState(false);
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

    // a short pause lets a dragged slider settle first
    useEffect(() => {
        if (!draft || !saved || saving) return;
        const patch = differences(saved, draft);
        if (!Object.keys(patch).length) return;
        const timer = window.setTimeout(() => {
            setSaving(true);
            api.savePracticeSettings(revision, patch)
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
    const pseudoControl = <label className="pseudo-percent">
        <span className="visually-hidden">{t('settings.pseudoPercent')}</span>
        <input type="number" className="settings-keyboard-size" min={0} max={100} value={draft.typingKeysPseudoPercent ?? ''} placeholder={t('settings.pseudoAuto')} aria-label={t('settings.pseudoPercent')} title={t('settings.pseudoPercentHelp')} onChange={(e) => set({ typingKeysPseudoPercent: e.target.value === '' ? null : Math.min(100, Math.max(0, Math.round(Number(e.target.value)))) })} />
        <span>%</span>
    </label>;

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
                    <button
                        type="button"
                        className="btn"
                        aria-label={t('settings.shareTest')}
                        title={t('settings.shareTest')}
                        data-testid="share-settings"
                        onClick={() => {
                            const link = window.location.origin + sharedSettingsPath('/test', { words: draft.typingKeysWords, capitals: draft.typingKeysCapitals, punctuation: draft.typingKeysPunctuation, numbers: draft.typingKeysNumbers });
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
            <div className="card settings-card">
                <Title icon="pi-desktop" text={t('settings.display')} />
                <div className="settings-fields settings-fields-display">
                    <div className="settings-col">
                        <Slider
                            icon="pi-calendar-clock"
                            label={t('settings.dailyGoal')}
                            help={t('settings.dailyGoalHelp')}
                            min={0}
                            max={60}
                            step={5}
                            value={draft.typingDailyGoalMinutes}
                            shown={draft.typingDailyGoalMinutes ? t('units.min', { value: draft.typingDailyGoalMinutes }) : t('settings.off')}
                            onChange={(v) => set({ typingDailyGoalMinutes: v })}
                            testId="set-daily-goal"
                        />
                        <ShowStatsToggle
                            showIcon
                            checked={showStats}
                            onChange={(value) => {
                                saveShowStats(value);
                                setShowStats(value);
                            }}
                        />
                        <label className="check">
                            <input
                                type="checkbox"
                                checked={draft.typingSoundsEnabled}
                                onChange={(e) => set({ typingSoundsEnabled: e.target.checked })}
                                data-testid="set-typing-sounds"
                            />{' '}
                            <i className="pi pi-volume-up" aria-hidden="true" /> {t('settings.sounds')}
                        </label>
                        <label className="check">
                            <input
                                type="checkbox"
                                checked={showToasts}
                                onChange={(e) => {
                                    saveShowToasts(e.target.checked);
                                    setShowToasts(e.target.checked);
                                }}
                                data-testid="set-show-toasts"
                            />{' '}
                            <i className="pi pi-bell" aria-hidden="true" /> {t('settings.toasts')}
                        </label>
                        <div className="settings-keyboard">
                            <label className="settings-label" htmlFor="set-keyboard-view">
                                <i className="pi pi-keyboard" aria-hidden="true" /> {t('settings.keyboard')}
                            </label>
                            {keyboardLayouts(draft.typingLanguage).length > 1 && (
                                <span className="settings-keyboard-row">
                                    <select
                                        id="set-keyboard-layout"
                                        value={readKeyboardLayout(draft.typingLanguage)}
                                        aria-label={t('settings.keyboardLayout')}
                                        title={t('settings.keyboardLayout')}
                                        onChange={(e) => {
                                            saveKeyboardLayout(e.target.value, draft.typingLanguage);
                                            refreshKeyboardView((v) => v + 1);
                                        }}
                                        data-testid="set-keyboard-layout"
                                    >
                                        <optgroup label={t('settings.layoutGroupDefault')}>
                                            <option value={defaultKeyboardLayout(draft.typingLanguage)}>{layoutName(defaultKeyboardLayout(draft.typingLanguage))}</option>
                                        </optgroup>
                                        {(['popular', 'more'] as const).map((group) => {
                                            const ids = keyboardLayoutGroups(draft.typingLanguage)[group];
                                            return ids.length === 0 ? null : (
                                                <optgroup key={group} label={t(group === 'popular' ? 'settings.layoutGroupPopular' : 'settings.layoutGroupMore')}>
                                                    {ids.map((id) => <option key={id} value={id}>{layoutName(id)}</option>)}
                                                </optgroup>
                                            );
                                        })}
                                    </select>
                                    {(['ansi', 'iso'] as KeyboardView[]).includes(readKeyboardView(draft.typingLanguage)) && (
                                        <span className="segmented key-zones" role="radiogroup" aria-label={t('settings.zones')}>
                                            {KEY_ZONES.map((zones) => (
                                                <label key={zones} className={readKeyZones() === zones ? 'on' : ''} title={t(zones === 'standard' ? 'settings.zonesStandard' : 'settings.zonesSymmetric')}>
                                                    <input
                                                        type="radio"
                                                        name="set-key-zones"
                                                        checked={readKeyZones() === zones}
                                                        aria-label={t(zones === 'standard' ? 'settings.zonesStandard' : 'settings.zonesSymmetric')}
                                                        onChange={() => {
                                                            saveKeyZones(zones);
                                                            refreshKeyboardView((v) => v + 1);
                                                        }}
                                                        data-testid={`set-key-zones-${zones}`}
                                                    />
                                                    <i className={`pi ${zones === 'standard' ? 'pi-zones-standard' : 'pi-zones-symmetric'}`} aria-hidden="true" />
                                                </label>
                                            ))}
                                        </span>
                                    )}
                                </span>
                            )}
                            <span className="settings-keyboard-row">
                            <select
                                id="set-keyboard-view"
                                value={readKeyboardView(draft.typingLanguage)}
                                onChange={(e) => {
                                    const view = e.target.value as KeyboardView;
                                    saveKeyboardView(view, draft.typingLanguage);
                                    refreshKeyboardView((v) => v + 1);
                                }}
                                data-testid="set-keyboard-view"
                            >
                                {keyboardViews(draft.typingLanguage).map((view) => (
                                    <option key={view} value={view}>
                                        <i className={`pi keyboard-view-icon ${keyboardViewIcons[view]}`} aria-hidden="true" />
                                        {t(`settings.keyboard_${view}`)}
                                    </option>
                                ))}
                            </select>
                            <input
                                type="number"
                                className="settings-keyboard-size"
                                min={MIN_KEYBOARD_SIZE}
                                max={MAX_KEYBOARD_SIZE}
                                step={KEYBOARD_SIZE_STEP}
                                value={keyboardSize}
                                aria-label={t('settings.keyboardSize')}
                                title={t('settings.keyboardSize')}
                                onChange={(e) => {
                                    const value = Math.round(Number(e.target.value) / KEYBOARD_SIZE_STEP) * KEYBOARD_SIZE_STEP;
                                    if (value < MIN_KEYBOARD_SIZE || value > MAX_KEYBOARD_SIZE) return;
                                    saveKeyboardSize(value);
                                    setKeyboardSize(value);
                                }}
                                data-testid="set-keyboard-size"
                            />
                            <span className="muted">%</span>
                            <label className="check settings-keyboard-hands">
                                <input
                                    type="checkbox"
                                    checked={keyboardHands}
                                    disabled={readKeyboardView(draft.typingLanguage) === 'none'}
                                    onChange={(e) => {
                                        saveKeyboardHands(e.target.checked);
                                        setKeyboardHands(e.target.checked);
                                    }}
                                    data-testid="set-keyboard-hands"
                                />{' '}
                                {t('settings.keyboardHands')}
                            </label>
                            </span>
                            {readKeyboardView(draft.typingLanguage) !== 'none' && (
                                <div className="settings-keyboard-preview" data-testid="keyboard-preview">
                                    <TypingKeyboard
                                        key={`${draft.typingLanguage}-${keyboardSize}`}
                                        next={null}
                                        hands={false}
                                        lang={draft.typingLanguage}
                                        geometry={readKeyboardView(draft.typingLanguage) as KeyboardGeometry}
                                        layout={readKeyboardLayout(draft.typingLanguage)}
                                    />
                                    {/* the room on the right is kept either way, so the keys do not move when the hands are switched */}
                                    <span className="settings-keyboard-hand">{keyboardHands && <HandSample />}</span>
                                </div>
                            )}
                        </div>
                    </div>
                    <div>
                        <Slider
                            icon="pi-align-left"
                            label={t('settings.textSize')}
                            help={t('settings.textSizeHelp')}
                            min={MIN_TEXT_SIZE}
                            max={MAX_TEXT_SIZE}
                            step={5}
                            value={textSize}
                            shown={percent(textSize)}
                            onChange={(v) => {
                                saveTypingTextSize(v);
                                setTextSize(v);
                            }}
                            testId="set-typing-text-size"
                        />
                        <div className="word-style">
                            <span className="settings-label">
                                <i className="pi pi-palette" aria-hidden="true" /> {t('settings.wordStyle')}
                            </span>
                            <WordLookRow
                                label={t('settings.realWords')}
                                look={wordStyle.real}
                                themeColor={THEME_COLORS[theme].real}
                                onChange={(real) => changeWordStyle({ ...wordStyle, real })}
                                testId="set-style-real"
                            />
                            {wordStyle.markPseudo && (
                                <WordLookRow
                                    label={t('settings.pseudoWords')}
                                    look={wordStyle.pseudo}
                                    themeColor={THEME_COLORS[theme].pseudo}
                                    onChange={(pseudo) => changeWordStyle({ ...wordStyle, pseudo })}
                                    testId="set-style-pseudo"
                                >
                                    {pseudoControl}
                                </WordLookRow>
                            )}
                            {!wordStyle.markPseudo && <div className="word-style-row"><span>{t('settings.pseudoPercent')}</span>{pseudoControl}</div>}
                            <p className="muted small">{t('settings.pseudoPercentHelp')}</p>
                            <div className="word-style-row">
                                <label className="check">
                                    <input
                                        type="checkbox"
                                        checked={wordStyle.markPseudo}
                                        onChange={(e) => changeWordStyle({ ...wordStyle, markPseudo: e.target.checked })}
                                        data-testid="set-mark-pseudo"
                                    />{' '}
                                    {t('settings.pseudoMark')}
                                </label>
                                {JSON.stringify(wordStyle) !== JSON.stringify(DEFAULT_WORD_STYLE) && (
                                    <button type="button" className="btn word-style-btn" onClick={() => changeWordStyle(DEFAULT_WORD_STYLE)}>
                                        <i className="pi pi-refresh" aria-hidden="true" /> {t('settings.styleReset')}
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            </div>
            <AccountCard onNavigate={onNavigate} />
            {msg && (
                <p className="muted small" role="status">
                    {msg.text()}
                </p>
            )}
        </section>
    );
}

/** The account part of the settings: a guest is told how to keep progress; an account can rename, log out and delete everything. */
function AccountCard({ onNavigate }: { onNavigate: (path: string) => void }) {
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
                                {t('settings.avatarRemove')}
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
