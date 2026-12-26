import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { TrainingTargets, TypingLanguage } from '@typeguru/contracts';
import type { KeyboardView } from '../../components/TypingKeyboard';
import type { WordLook } from '../../components/typingWordStyle';
import { rangeFill } from '../../components/rangeFill';


/** the stored training settings as the page edits them (one record per typing language for the targets) */
export type Draft = {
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

export const keyboardViewIcons: Record<KeyboardView, string> = {
    none: 'pi-keyboard-view-none',
    ansi: 'pi-keyboard',
    iso: 'pi-keyboard-view-iso',
    matrix: 'pi-keyboard-view-split',
};

/** a share as the sliders show it */
export const percent = (value: number): string => `${value}%`;

/** one setting chosen on a scale: its name with an icon, the slider, the chosen value and a short explanation */
export function Slider({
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
                    style={rangeFill(value, min, max)}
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

/** one word kind in one short row: a leading mark or switch, a sample in its own look, the colour, bold and italic */
export function WordLookRow({
    label,
    look,
    themeColor,
    onChange,
    testId,
    lead,
    off = false,
    children,
}: {
    label: string;
    look: WordLook & { italic: boolean };
    themeColor: string;
    onChange: (change: Partial<WordLook>) => void;
    testId: string;
    lead: ReactNode;
    /** these words are switched off: the row is grey and its look cannot be changed */
    off?: boolean;
    children?: ReactNode;
}) {
    const { t } = useTranslation();
    return (
        <div className={off ? 'word-style-row word-style-off' : 'word-style-row'} data-testid={testId}>
            <span className="word-style-lead">{lead}</span>
            <span
                className="word-style-sample"
                style={{ color: off ? undefined : look.color ?? themeColor, fontWeight: look.bold ? 600 : 400, fontStyle: look.italic ? 'italic' : 'normal' }}
            >
                {label}
            </span>
            <input
                type="color"
                value={look.color ?? themeColor}
                aria-label={`${label}: ${t('settings.styleColor')}`}
                title={t('settings.styleColor')}
                disabled={off}
                onChange={(e) => onChange({ color: e.target.value })}
            />
            <button
                type="button"
                className="btn word-style-btn"
                aria-pressed={look.bold}
                aria-label={`${label}: ${t('settings.styleBold')}`}
                title={t('settings.styleBold')}
                disabled={off}
                onClick={() => onChange({ bold: !look.bold })}
            >
                <b>B</b>
            </button>
            <button
                type="button"
                className="btn word-style-btn"
                aria-pressed={look.italic}
                aria-label={`${label}: ${t('settings.styleItalic')}`}
                title={t('settings.styleItalic')}
                disabled={off}
                onClick={() => onChange({ italic: !look.italic })}
            >
                <i>I</i>
            </button>
            {children}
        </div>
    );
}

export const Title = ({ icon, text }: { icon: string; text: string }) => (
    <h4 className="settings-title">
        <i className={`pi ${icon}`} aria-hidden="true" /> {text}
    </h4>
);

