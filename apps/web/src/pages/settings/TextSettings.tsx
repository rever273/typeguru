/** What the text of a lesson has: its length, capitals, punctuation marks and numbers; a link that shares the choice. */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { errorNote, note as message, type Note } from '../../i18n/errors';
import { sharedSettingsPath } from '../../components/sharedSettings';
import { LessonTextHelp } from '../../components/TrainingDialog';
import { percent, Slider, Title, type Draft } from './controls';

export function TextSettings({ draft, set, setMsg }: { draft: Draft; set: (change: Partial<Draft>) => void; setMsg: (msg: Note) => void }) {
    const { t } = useTranslation();
    const [textHelp, setTextHelp] = useState(false);
    return (
        <>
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
        </>
    );
}
