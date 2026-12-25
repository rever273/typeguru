import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import type { Theme } from '../../components/theme';
import { readShowStats, saveShowStats, ShowStatsToggle } from '../KeysResult';
import { readTypingTextSize, saveTypingTextSize, MIN_TEXT_SIZE, MAX_TEXT_SIZE } from '../../components/typingTextSize';
import { readShowToasts, saveShowToasts } from '../../components/cheers';
import { percent, Slider, Title, type Draft } from './controls';
import { KeyboardSettings } from './KeyboardSettings';
import { WordStyleSettings } from './WordStyleSettings';

/** The display part of the settings: daily goal, sounds, keyboard layout and view, report and notes, text size and word looks (kept in this browser, except the goal and sounds). */
export function SettingsDisplay({ draft, set, theme }: { draft: Draft; set: (change: Partial<Draft>) => void; theme: Theme }) {
    const { t } = useTranslation();
    const [showStats, setShowStats] = useState(readShowStats);
    const [showToasts, setShowToasts] = useState(readShowToasts);
    const [textSize, setTextSize] = useState(readTypingTextSize);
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
                    <KeyboardSettings lang={draft.typingLanguage} />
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
                    <WordStyleSettings draft={draft} set={set} theme={theme} />
                </div>
            </div>
        </div>
    );
}
