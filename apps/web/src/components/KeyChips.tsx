/** The row of letter chips: each letter's progress to the speed target, coloured from red to green (Key Builder and Statistics). */
import { minKeyLessons } from '@typeguru/core';
import { useEffect, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import type { TypingKeyState } from '../api';
import { keyFillStyle } from './keyFillStyle';
import { fmtSpeed, type SpeedUnit } from './KeyMeters';

// Keep white letters readable across the scale and reserve a distinct green for completion.
const chipPalette = [
    [0, '#d95361'], [35, '#da7040'], [60, '#c78c2a'], [75, '#91a137'],
    [85, '#6da43d'], [99, '#439e51'], [100, '#10b65c'],
] as const;

function chipTone(percent: number) {
    for (let i = 1; i < chipPalette.length; i++) {
        const [end, to] = chipPalette[i]!;
        if (percent > end) continue;
        if (percent === end) return to;
        const [start, from] = chipPalette[i - 1]!;
        return `color-mix(in srgb, ${from}, ${to} ${(percent - start) * 100 / (end - start)}%)`;
    }
    return chipPalette[0][1];
}

function chipPercent(key: TypingKeyState, target: number, goal: number) {
    const readiness = key.goalReadiness ?? ((key.confidence ?? 0) * target) / goal;
    return key.included && key.cpm !== null ? Math.round(Math.max(0, Math.min(1, readiness)) * 100) : 0;
}

export function KeyChips({
    keys,
    previousKeys,
    targetCpm,
    goalCpm,
    numbered = true,
    unit,
    onPick,
    showFocus = true,
}: {
    keys: TypingKeyState[];
    previousKeys?: TypingKeyState[];
    targetCpm: number;
    goalCpm: number;
    numbered?: boolean;
    unit: SpeedUnit;
    /** a click on a chip: show where its letter is on the keyboard */
    onPick?: (letter: string) => void;
    /** mark the key the lessons focus on (the practice page); Statistics shows the keys without it */
    showFocus?: boolean;
}) {
    const { t } = useTranslation();
    const minimumLessons = minKeyLessons(keys.filter((key) => key.included).length);
    const next = keys.findIndex(key => !key.included);
    const [hover, setHover] = useState<number | null>(null);
    useEffect(() => {
        if (hover === null) return;
        const hide = () => setHover(null);
        window.addEventListener('keydown', hide, true);
        window.addEventListener('pointerdown', hide);
        return () => {
            window.removeEventListener('keydown', hide, true);
            window.removeEventListener('pointerdown', hide);
        };
    }, [hover]);
    return (
        <div className={`keys-chips${numbered ? ' keys-chips-row' : ''}`} style={{ '--n': keys.length } as CSSProperties} aria-label={t('chips.label')} onPointerLeave={() => setHover(null)}>
            {keys.map((k, idx) => {
                const acc = k.errorRate == null ? null : Math.round((1 - k.errorRate) * 1000) / 10;
                let why = '';
                if (k.included && k.speedReady !== undefined) {
                    if (k.speedReady) why = t('chips.reached');
                    else if (k.lessons < minimumLessons) why = ` · ${t('next.moreNeeded', { count: minimumLessons - k.lessons })}`;
                    else why = t('chips.needsSpeed');
                }
                const title = k.included
                    ? `${t('chips.title', { letter: k.letter.toUpperCase(), speed: k.cpm == null ? t('chips.noData') : fmtSpeed(k.cpm, unit), accuracy: acc == null ? '—' : `${acc}%`, target: fmtSpeed(targetCpm, unit) })}${why}${showFocus && k.focused ? t('chips.focused') : ''}`
                    : t('chips.later', { letter: k.letter.toUpperCase() });
                const percent = chipPercent(k, targetCpm, goalCpm);
                const previous = previousKeys?.[idx];
                const before = previous?.letter === k.letter ? chipPercent(previous, targetCpm, goalCpm) : percent;
                const opened = previous?.letter === k.letter && !previous.included && k.included;
                const style = numbered ? {
                    '--fill': `${percent}%`, '--before': `${before}%`,
                    '--tone': chipTone(percent),
                } as CSSProperties : keyFillStyle(percent / 100);
                const chip = (
                    <span
                        className={`keys-chip keys-heat-key${!k.included ? ' off' : k.cpm === null ? ' fresh' : ''}${showFocus && k.focused ? ' focused' : ''}`}
                        style={style}
                        title={numbered ? undefined : title}
                        role="img"
                        aria-label={title}
                    >
                        {numbered && <span aria-hidden="true" className={`chip-face${percent === 100 ? ' complete' : ''}`} />}
                        {k.letter}
                    </span>
                );
                if (!numbered)
                    return (
                        <span key={k.letter} className={`keys-chip-solo${onPick ? ' pickable' : ''}`} onClick={onPick ? () => onPick(k.letter) : undefined}>
                            {chip}
                        </span>
                    );
                return (
                    <span key={k.letter}
                        className={`keys-chip-cell${onPick ? ' pickable' : ''}${idx === next ? ' is-next' : ''}${opened ? ' just-opened' : ''}${before !== percent ? ' changed' : ''}`}
                        onPointerEnter={e => { if (e.pointerType !== 'touch') setHover(idx); }}
                        onPointerUp={e => { if (e.pointerType === 'touch') setHover(idx); }}
                        onClick={onPick ? () => onPick(k.letter) : undefined}>
                        {chip}
                        <span className="keys-chip-num">{idx + 1}</span>
                        {hover === idx && (
                            <span className="chip-preview" aria-hidden="true" style={{ '--pos': (idx + 0.5) / keys.length } as CSSProperties}>
                                {!k.included ? (idx === next ? `${t('game.nextLetter')} · ${k.letter.toUpperCase()}` : title) : <>
                                    <strong>{k.letter.toUpperCase()}{showFocus && k.focused && t('chips.focused')}<b>{k.cpm === null ? t('chips.noData') : `${percent}%`}</b></strong>
                                    <span>{t('keyboard.speed')}<b>{k.cpm === null ? '—' : fmtSpeed(k.cpm, unit)}</b></span>
                                    <span>{t('settings.goal')}<b>{fmtSpeed(goalCpm, unit)}</b></span>
                                    <span>{t('common.accuracy')}<b>{acc === null ? '—' : `${acc}%`}</b></span>
                                    <span><span className="chip-lessons">{t('activity.lessons')}</span><b>{k.lessons}</b></span>
                                    <span>{t('settings.target')}<b>{fmtSpeed(targetCpm, unit)}</b></span>
                                    <small>{why.replace(/^\s*·\s*/, '')}</small>
                                    <span className="chip-meter" style={style} />
                                </>}
                            </span>
                        )}
                    </span>
                );
            })}
        </div>
    );
}
