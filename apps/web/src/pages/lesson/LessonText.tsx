/** The text of a lesson: its words with the cursor, the typed letters and the mistakes. */
import { memo, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import type { TypingLanguage } from '@typeguru/contracts';
import type { TypingKeyToken } from '../../api';
import { wordStyleVars, type WordStyle } from '../../components/typingWordStyle';
import type { Engine } from './typingEngine';

const LessonWord = memo(function LessonWord({
    token,
    position,
    missed,
    current,
    last,
    title,
}: {
    token: TypingKeyToken;
    position: number;
    /** per character: 1 = a wrong key, 2 = only a wrong Shift, 0 = neither */
    missed: string;
    current: boolean;
    last: boolean;
    title?: string;
}) {
    const cls = (index: number) =>
        `keys-char${index === position ? ' cursor' : ''}${index < position ? (missed[index] === '1' ? ' typed missed' : missed[index] === '2' ? ' typed slip' : ' typed') : ''}`;
    return (
        <span className={`keys-token ${token.kind === 'pseudo' ? 'pseudo' : 'real'}${current ? ' current' : ''}`} title={title}>
            <span className="keys-word">
                <span className="keys-letters">
                    {[...token.text].map((char, index) => (
                        <span key={index} className={cls(index)}>
                            {char}
                        </span>
                    ))}
                </span>
                {!last && <span className={`${cls(token.text.length)} space`}>{'\u00a0'}</span>}
            </span>
        </span>
    );
});

export function LessonText({
    tokens,
    engine: e,
    currentIndex,
    wrongFlash,
    intro,
    textSize,
    wordStyle,
    lang,
    onClick,
}: {
    tokens: TypingKeyToken[];
    engine: Engine;
    /** the token the cursor is in */
    currentIndex: number;
    wrongFlash: 'wrong' | 'slip' | null;
    /** the very first lesson, before its first key */
    intro: boolean;
    textSize: number;
    wordStyle: WordStyle;
    lang: TypingLanguage;
    onClick: () => void;
}) {
    const { t } = useTranslation();
    let offset = 0;
    return (
        <div
            className={`keys-text${wrongFlash ? ` ${wrongFlash}` : ''}${intro ? ' keys-text-intro' : ''}`}
            style={{ '--typing-font-scale': textSize / 100, ...wordStyleVars(wordStyle, lang) } as CSSProperties}
            aria-label={t('game.textLabel')}
            data-cursor={wordStyle.cursor}
            onClick={onClick}
        >
            {tokens.map((tok, i) => {
                const start = offset;
                offset = start + tok.text.length + 1;
                const last = i === tokens.length - 1;
                const length = tok.text.length + (last ? 0 : 1);
                const position = Math.max(-1, Math.min(length, e.pos - start));
                let missed = '';
                for (let k = 0; k < length; k++) missed += e.missed.has(start + k) ? '1' : e.slips.has(start + k) ? '2' : '0';
                return (
                    <LessonWord
                        key={i}
                        token={tok}
                        position={position}
                        missed={missed}
                        current={i === currentIndex}
                        last={last}
                        title={tok.kind === 'pseudo' && wordStyle.markPseudo ? t('game.pseudoTitle') : undefined}
                    />
                );
            })}
        </div>
    );
}
