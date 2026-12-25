/** The head line of the lesson's bar: its number, today's goal, the offline notice, the help and the pause. */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import type { TypingLanguage } from '@typeguru/contracts';
import { wordStyleVars, type WordStyle } from '../../components/typingWordStyle';

/** the buttons at the end of the line: "?" with the help of the lesson, and the pause (a test has none) */
function LessonTools({
    test,
    lang,
    wordStyle,
    paused,
    onTogglePause,
}: {
    test: boolean;
    lang: TypingLanguage;
    wordStyle: WordStyle;
    paused: boolean;
    onTogglePause: () => void;
}) {
    const { t } = useTranslation();
    // the help of the lesson, behind the "?" of the bar: a click elsewhere closes it
    const [helpOpen, setHelpOpen] = useState(false);
    const toolsRef = useRef<HTMLSpanElement>(null);
    useEffect(() => {
        if (!helpOpen) return;
        const close = (ev: PointerEvent) => {
            if (!toolsRef.current?.contains(ev.target as Node)) setHelpOpen(false);
        };
        document.addEventListener('pointerdown', close);
        return () => document.removeEventListener('pointerdown', close);
    }, [helpOpen]);
    return (
        <span className="kbar-tools" ref={toolsRef}>
            <button
                type="button"
                className={`kbar-tool${helpOpen ? ' on' : ''}`}
                onClick={(ev) => {
                    setHelpOpen((open) => !open);
                    ev.currentTarget.blur();
                }}
                aria-expanded={helpOpen}
                aria-label={t('game.helpTitle')}
                title={t('game.helpTitle')}
                data-testid="keys-help"
            >
                <i className="pi pi-question" aria-hidden="true" />
            </button>
            {!test && (
                <button
                    type="button"
                    className={`kbar-tool${paused ? ' on' : ''}`}
                    onClick={(ev) => {
                        onTogglePause();
                        ev.currentTarget.blur(); // Enter or Space typed next must not press it again
                    }}
                    aria-label={paused ? t('game.resume') : t('game.pause')}
                    title={`${paused ? t('game.resume') : t('game.pause')} (Esc)`}
                    data-testid="keys-pause"
                >
                    <i className={`pi ${paused ? 'pi-play' : 'pi-pause'}`} aria-hidden="true" />
                </button>
            )}
            {helpOpen && (
                <span className="kbar-help" role="note" style={wordStyleVars(wordStyle, lang) as CSSProperties} data-testid="keys-help-text">
                    {test ? (
                        <>
                            {t('test.help')}
                            <span className="kbar-help-more">
                                <Trans i18nKey="game.hotkeysTest" components={{ k: <kbd className="hotkey" /> }} />
                            </span>
                        </>
                    ) : (
                        <>
                            <Trans
                                i18nKey={`game.help_${lang}`}
                                components={{ real: <span className="keys-legend real" />, pseudo: <span className="keys-legend pseudo" /> }}
                            />
                            <span className="kbar-help-more">
                                <Trans i18nKey="game.helpSettings" components={{ b: <b /> }} />
                            </span>
                            <span className="kbar-help-more">
                                <Trans i18nKey="game.hotkeys" components={{ k: <kbd className="hotkey" /> }} />
                            </span>
                        </>
                    )}
                </span>
            )}
        </span>
    );
}

export function LessonBarHead({
    test,
    lessonNumber,
    offline,
    dailySeconds,
    dailyGoal,
    ...tools
}: {
    test: boolean;
    lessonNumber: number;
    offline: boolean;
    /** today's typing time; null: not known */
    dailySeconds: number | null;
    /** minutes; 0: no goal */
    dailyGoal: number;
    lang: TypingLanguage;
    wordStyle: WordStyle;
    paused: boolean;
    onTogglePause: () => void;
}) {
    const { t } = useTranslation();
    return (
        <div className="kbar-head">
            <span className="kbar-lesson">
                {test ? t('test.title') : t('game.currentLesson', { number: String(lessonNumber).padStart(2, '0') })}
            </span>
            {!test && dailyGoal > 0 && (
                <span className="typing-daily-goal muted small">
                    {dailySeconds === null
                        ? t('game.dailyUnavailable')
                        : t('game.dailyGoal', {
                              minutes: Math.floor(dailySeconds / 60),
                              goal: dailyGoal,
                              percent: Math.round((dailySeconds / (dailyGoal * 60)) * 100),
                          })}
                    <span className="typing-daily-goal-track" aria-hidden="true">
                        <span style={{ width: `${Math.min(100, ((dailySeconds ?? 0) / (dailyGoal * 60)) * 100)}%` }} />
                    </span>
                </span>
            )}
            {offline && (
                <span className="notice notice-warning small" role="status" data-testid="offline-banner">
                    {t('game.offlineBanner')}
                </span>
            )}
            <LessonTools test={test} {...tools} />
        </div>
    );
}
