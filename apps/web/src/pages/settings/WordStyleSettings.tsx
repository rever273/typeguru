/** How real words, pseudo-words and the cursor look in a lesson, and how many pseudo-words it has. */
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Theme } from '../../components/theme';
import { CURSOR_STYLES, DEFAULT_WORD_STYLE, italicOf, readPseudoPercent, readWordStyle, savePseudoPercent, saveWordStyle, THEME_COLORS, type WordStyle } from '../../components/typingWordStyle';
import { WordLookRow, type Draft } from './controls';

/** full class names, so the icon build finds them */
const CURSOR_ICONS = { block: 'pi-cursor-block', bar: 'pi-cursor-bar', underline: 'pi-cursor-underline' } as const;

/** the share of pseudo-words in percent, in its row; empty: chosen by the lesson */
function PseudoShare({ draft, set, off, onSwitchOff }: { draft: Draft; set: (change: Partial<Draft>) => void; off: boolean; onSwitchOff: (before: number | null) => void }) {
    const { t } = useTranslation();
    // what is being typed in the field: a 0 on the way to another number switches nothing off until the field is left
    const [typed, setTyped] = useState<string | null>(null);
    const beforeTyping = useRef<number | null>(null);
    const share = (text: string) => text === '' ? null : Math.min(100, Math.max(0, Math.round(Number(text))));
    // the explanation is a hint over the value: on hover, and on focus for the keyboard and touch
    return <span className="hotkeys-tip pseudo-tip">
        <label className="pseudo-percent">
            <span className="visually-hidden">{t('settings.pseudoPercent')}</span>
            <input type="number" className="settings-keyboard-size" min={0} max={100} disabled={off} value={typed ?? draft.typingKeysPseudoPercent ?? ''} placeholder={t('settings.pseudoAuto')} aria-label={t('settings.pseudoPercent')} aria-describedby="settings-pseudo-help"
                onFocus={() => { beforeTyping.current = draft.typingKeysPseudoPercent; }}
                onChange={(e) => {
                    setTyped(e.target.value);
                    const value = share(e.target.value);
                    if (value !== 0) set({ typingKeysPseudoPercent: value });
                }}
                onBlur={() => {
                    if (typed !== null && share(typed) === 0) onSwitchOff(beforeTyping.current);
                    setTyped(null);
                }}
                data-testid="set-pseudo-percent" />
        </label>
        <span className="pseudo-tip-mark" tabIndex={0} aria-describedby="settings-pseudo-help">%</span>
        <span className="hotkeys-tip-text" role="tooltip" id="settings-pseudo-help">{t(off ? 'settings.pseudoOffHelp' : 'settings.pseudoPercentHelp')}</span>
    </span>;
}

export function WordStyleSettings({ draft, set, theme }: { draft: Draft; set: (change: Partial<Draft>) => void; theme: Theme }) {
    const { t } = useTranslation();
    const [wordStyle, setWordStyle] = useState<WordStyle>(readWordStyle);
    const changeWordStyle = (next: WordStyle) => {
        saveWordStyle(next);
        setWordStyle(next);
    };
    // pseudo-words switched off is a share of 0 %; switching them on again brings the earlier choice back
    const pseudoOff = draft.typingKeysPseudoPercent === 0;
    const switchPseudoOff = (before: number | null) => {
        if (before !== 0) savePseudoPercent(before);
        set({ typingKeysPseudoPercent: 0 });
    };
    return (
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
                <PseudoShare draft={draft} set={set} off={pseudoOff} onSwitchOff={switchPseudoOff} />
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
    );
}
