import { useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import type { Theme } from '../../components/theme';
import { readShowStats, saveShowStats, ShowStatsToggle } from '../KeysResult';
import { readTypingTextSize, saveTypingTextSize, MIN_TEXT_SIZE, MAX_TEXT_SIZE } from '../../components/typingTextSize';
import { readShowToasts, saveShowToasts } from '../../components/cheers';
import { defaultKeyboardLayout, KEY_ZONES, readAngleMod, saveAngleMod, readKeyZones, saveKeyZones, keyboardLayoutGroups, keyboardLayouts, keyboardViews, readKeyboardLayout, readKeyboardView, saveKeyboardLayout, saveKeyboardView, HandSample, STANDARD_LAYOUT, TypingKeyboard, type KeyboardGeometry, type KeyboardView } from '../../components/TypingKeyboard';
import { KEYBOARD_SIZE_STEP, MAX_KEYBOARD_SIZE, MIN_KEYBOARD_SIZE, readKeyboardHands, readKeyboardHighlight, readKeyboardSize, saveKeyboardHands, saveKeyboardHighlight, saveKeyboardSize } from '../../components/keyboardSize';
import { CURSOR_STYLES, DEFAULT_WORD_STYLE, italicOf, readPseudoPercent, readWordStyle, savePseudoPercent, saveWordStyle, THEME_COLORS, type WordStyle } from '../../components/typingWordStyle';
import { keyboardViewIcons, Slider, Title, WordLookRow, type Draft } from './controls';

/** full class names, so the icon build finds them */
const CURSOR_ICONS = { block: 'pi-cursor-block', bar: 'pi-cursor-bar', underline: 'pi-cursor-underline' } as const;

/** The display part of the settings: daily goal, sounds, keyboard layout and view, report and notes, text size and word looks (kept in this browser, except the goal and sounds). */
export function SettingsDisplay({ draft, set, theme }: { draft: Draft; set: (change: Partial<Draft>) => void; theme: Theme }) {
    const { t } = useTranslation();
    const [showStats, setShowStats] = useState(readShowStats);
    const [, refreshKeyboardView] = useState(0);
    const layoutName = (id: string) => t(id === STANDARD_LAYOUT ? `settings.layout_standard_${draft?.typingLanguage ?? 'en'}` : `settings.layout_${id.replace(/-/g, '_')}`);
    const [keyboardSize, setKeyboardSize] = useState(readKeyboardSize);
    const [keyboardHands, setKeyboardHands] = useState(readKeyboardHands);
    const [keyboardHighlight, setKeyboardHighlight] = useState(readKeyboardHighlight);
    const [showToasts, setShowToasts] = useState(readShowToasts);
    const [textSize, setTextSize] = useState(readTypingTextSize);
    const [wordStyle, setWordStyle] = useState<WordStyle>(readWordStyle);
    const changeWordStyle = (next: WordStyle) => {
        saveWordStyle(next);
        setWordStyle(next);
    };
    const percent = (value: number) => `${value}%`;
    const view = readKeyboardView(draft.typingLanguage);
    const staggered = view === 'ansi' || view === 'iso';
    const angleMod = readAngleMod(draft.typingLanguage);
    // pseudo-words switched off is a share of 0 %; switching them on again brings the earlier choice back
    const pseudoOff = draft.typingKeysPseudoPercent === 0;
    const switchPseudoOff = (before: number | null) => {
        if (before !== 0) savePseudoPercent(before);
        set({ typingKeysPseudoPercent: 0 });
    };
    // what is being typed in the field: a 0 on the way to another number switches nothing off until the field is left
    const [typed, setTyped] = useState<string | null>(null);
    const beforeTyping = useRef<number | null>(null);
    const share = (text: string) => text === '' ? null : Math.min(100, Math.max(0, Math.round(Number(text))));
    // the explanation is a hint over the value: on hover, and on focus for the keyboard and touch
    const pseudoControl = <span className="hotkeys-tip pseudo-tip">
        <label className="pseudo-percent">
            <span className="visually-hidden">{t('settings.pseudoPercent')}</span>
            <input type="number" className="settings-keyboard-size" min={0} max={100} disabled={pseudoOff} value={typed ?? draft.typingKeysPseudoPercent ?? ''} placeholder={t('settings.pseudoAuto')} aria-label={t('settings.pseudoPercent')} aria-describedby="settings-pseudo-help"
                onFocus={() => { beforeTyping.current = draft.typingKeysPseudoPercent; }}
                onChange={(e) => {
                    setTyped(e.target.value);
                    const value = share(e.target.value);
                    if (value !== 0) set({ typingKeysPseudoPercent: value });
                }}
                onBlur={() => {
                    if (typed !== null && share(typed) === 0) switchPseudoOff(beforeTyping.current);
                    setTyped(null);
                }}
                data-testid="set-pseudo-percent" />
        </label>
        <span className="pseudo-tip-mark" tabIndex={0} aria-describedby="settings-pseudo-help">%</span>
        <span className="hotkeys-tip-text" role="tooltip" id="settings-pseudo-help">{t(pseudoOff ? 'settings.pseudoOffHelp' : 'settings.pseudoPercentHelp')}</span>
    </span>;
    return (
        <div className="card settings-card">
            <div className="training-heading">
                <Title icon="pi-desktop" text={t('settings.display')} />
                {/* the shortcuts in a tooltip: on hover, and on focus for the keyboard */}
                <span className="hotkeys-tip">
                    <button type="button" className="btn" aria-label={t('settings.hotkeys')} aria-describedby="settings-hotkeys" data-testid="settings-hotkeys">
                        <i className="pi pi-keyboard" aria-hidden="true" />
                    </button>
                    <span className="hotkeys-tip-text" role="tooltip" id="settings-hotkeys">
                        <Trans i18nKey="game.hotkeys" components={{ k: <kbd className="hotkey" /> }} />
                    </span>
                </span>
            </div>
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
                                {staggered && (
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
                        {staggered && (
                            <span className="segmented key-zones" role="radiogroup" aria-label={t('settings.angle')}>
                                {[false, true].map((on) => (
                                    <label key={String(on)} className={angleMod === on ? 'on' : ''} title={t(on ? 'settings.angleOn' : 'settings.angleOff')}>
                                        <input
                                            type="radio"
                                            name="set-angle-mod"
                                            checked={angleMod === on}
                                            aria-label={t(on ? 'settings.angleOn' : 'settings.angleOff')}
                                            onChange={() => {
                                                saveAngleMod(on, draft.typingLanguage);
                                                refreshKeyboardView((v) => v + 1);
                                            }}
                                            data-testid={`set-angle-mod-${on ? 'on' : 'off'}`}
                                        />
                                        <i className={`pi ${on ? 'pi-angle-mod-on' : 'pi-angle-mod-off'}`} aria-hidden="true" />
                                    </label>
                                ))}
                            </span>
                        )}
                        </span>
                        <span className="settings-keyboard-row">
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
                        <label className="check settings-keyboard-hands">
                            <input
                                type="checkbox"
                                checked={keyboardHighlight}
                                disabled={readKeyboardView(draft.typingLanguage) === 'none'}
                                onChange={(e) => {
                                    saveKeyboardHighlight(e.target.checked);
                                    setKeyboardHighlight(e.target.checked);
                                }}
                                data-testid="set-keyboard-highlight"
                            />{' '}
                            {t('settings.keyboardHighlight')}
                        </label>
                        <label className="check settings-keyboard-hands settings-keyboard-size-field">
                            {t('settings.keyboardSizeLabel')}
                            <input
                                type="number"
                                className="settings-keyboard-size"
                                min={MIN_KEYBOARD_SIZE}
                                max={MAX_KEYBOARD_SIZE}
                                step={KEYBOARD_SIZE_STEP}
                                value={keyboardSize}
                                disabled={view === 'none'}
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
                            look={{ ...wordStyle.real, italic: wordStyle.real.italic ?? false }}
                            themeColor={THEME_COLORS[theme].real}
                            onChange={(change) => changeWordStyle({ ...wordStyle, real: { ...wordStyle.real, ...change } })}
                            testId="set-style-real"
                            lead={<i className="pi pi-book" aria-hidden="true" />}
                        />
                        <WordLookRow
                            label={t('settings.pseudoWords')}
                            // the old "not marked" choice shows the real words' look, until this row is changed
                            look={wordStyle.markPseudo
                                ? { ...wordStyle.pseudo, italic: italicOf(wordStyle.pseudo, draft.typingLanguage) }
                                : { ...wordStyle.real, color: wordStyle.real.color ?? THEME_COLORS[theme].real, italic: wordStyle.real.italic ?? false }}
                            themeColor={THEME_COLORS[theme].pseudo}
                            onChange={(change) => changeWordStyle({ ...wordStyle, markPseudo: true, pseudo: { ...wordStyle.pseudo, ...change } })}
                            testId="set-style-pseudo"
                            off={pseudoOff}
                            lead={<input
                                type="checkbox"
                                checked={!pseudoOff}
                                aria-label={t('settings.pseudoUse')}
                                title={t('settings.pseudoUse')}
                                onChange={(e) => e.target.checked ? set({ typingKeysPseudoPercent: readPseudoPercent() }) : switchPseudoOff(draft.typingKeysPseudoPercent)}
                                data-testid="set-use-pseudo"
                            />}
                        >
                            {pseudoControl}
                        </WordLookRow>
                        <div className="word-style-row">
                            <span>{t('settings.cursor')}</span>
                            <span className="segmented cursor-styles" role="radiogroup" aria-label={t('settings.cursor')}>
                                {CURSOR_STYLES.map((cursor) => (
                                    <label key={cursor} className={wordStyle.cursor === cursor ? 'on' : ''} title={t(`settings.cursor_${cursor}`)}>
                                        <input
                                            type="radio"
                                            name="set-cursor"
                                            checked={wordStyle.cursor === cursor}
                                            aria-label={t(`settings.cursor_${cursor}`)}
                                            onChange={() => changeWordStyle({ ...wordStyle, cursor })}
                                            data-testid={`set-cursor-${cursor}`}
                                        />
                                        <i className={`pi ${CURSOR_ICONS[cursor]}`} aria-hidden="true" />
                                    </label>
                                ))}
                            </span>
                        </div>
                        {JSON.stringify(wordStyle) !== JSON.stringify(DEFAULT_WORD_STYLE) && (
                            <div className="word-style-row">
                                <button type="button" className="btn word-style-btn" onClick={() => changeWordStyle(DEFAULT_WORD_STYLE)}>
                                    <i className="pi pi-refresh" aria-hidden="true" /> {t('settings.styleReset')}
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
