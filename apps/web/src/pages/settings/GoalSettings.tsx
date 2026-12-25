/** The training goals of the chosen layout: the target and goal speed, the accuracy, the recommendations. */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MAX_TRAINING_WPM, MIN_UNLOCK_WPM, type TrainingTargets } from '@typeguru/contracts';
import { TrainingHelp } from '../../components/TrainingDialog';
import { percent, Slider, Title, type Draft } from './controls';
import type { Dispatch, SetStateAction } from 'react';

const speed = (wpm: number) => `${wpm} WPM · ${wpm * 5} CPM`;

/** `complete`: every letter of the layout is open, so the target of the next letter has no use */
export function GoalSettings({ draft, set, setDraft, complete }: {
    draft: Draft;
    set: (change: Partial<Draft>) => void;
    setDraft: Dispatch<SetStateAction<Draft | null>>;
    complete: boolean;
}) {
    const { t } = useTranslation();
    const [help, setHelp] = useState(false);
    const setTargets = (change: TrainingTargets) =>
        setDraft((d) => d && { ...d, trainingTargets: { ...d.trainingTargets, [d.typingLanguage]: { ...d.trainingTargets[d.typingLanguage], ...change } } });
    const targets = draft.trainingTargets[draft.typingLanguage];
    return (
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
    );
}
