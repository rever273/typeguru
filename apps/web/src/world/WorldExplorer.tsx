import { capital } from '../components/letterCase';
import { useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { blocksFor, EXPLORER_ANIMALS, EXPLORER_FIREWORKS, EXPLORER_VISITORS, EXPLORER_WPM, explorer, kindsOf, sumOf } from './explorer';
import { REACTION_KINDS } from './interactions';

/** the explorer's notebook: what this browser has seen and done in TypeWorld (local only, see explorer.ts) */
export function WorldExplorer({ onClose }: { onClose: () => void }) {
    const { t, i18n } = useTranslation();
    const log = useMemo(() => explorer.read(), []);
    const num = (n: number) => Math.round(n).toLocaleString(i18n.language);
    useEffect(() => {
        // a modal: the world's own keys (build, destroy, rotate, the letters) wait while it is open
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Tab') return;
            e.stopPropagation();
            if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
            }
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [onClose]);

    const minutes = Math.floor(log.seconds / 60);
    const time = minutes >= 60 ? t('world.explorer.hours', { h: Math.floor(minutes / 60), m: minutes % 60 }) : t('world.explorer.minutes', { m: minutes });
    const animalsSeen = kindsOf(log.seen, EXPLORER_ANIMALS);
    const reactionsFound = kindsOf(log.clicks, REACTION_KINDS);
    const chests = kindsOf(log.clicks, ['chest:0', 'chest:1', 'chest:2']);
    const words = Object.entries(log.words);
    const longest = words.reduce((a, [w]) => (w.length > a.length ? w : a), '');
    const clicks = sumOf(log.clicks, REACTION_KINDS) + (log.clicks.horn ?? 0) + (log.clicks.greet ?? 0);
    const since = new Date(log.since).toLocaleDateString(i18n.language, { day: 'numeric', month: 'long', year: 'numeric' });

    const tiles: Array<[string, string, string]> = [
        ['pi-clock', time, t('world.explorer.time')],
        ['pi-map', t('world.explorer.cells', { n: num(log.distance) }), t('world.explorer.distance')],
        ['pi-blocks', num(blocksFor(log.seconds)), t('world.explorer.blocks', { wpm: EXPLORER_WPM })],
        ['pi-sparkles', `${reactionsFound} / ${REACTION_KINDS.length}`, t('world.explorer.reactions')],
    ];
    const rows = (items: Array<[string, number]>) => (
        <table className="world-explorer-table">
            <tbody>
                {items.map(([label, n]) => (
                    <tr key={label} className={n ? '' : 'none'}>
                        <th scope="row">{label}</th>
                        <td>{num(n)}</td>
                    </tr>
                ))}
            </tbody>
        </table>
    );

    return (
        <div className="world-explorer" role="dialog" aria-modal="true" aria-labelledby="world-explorer-title" onClick={(e) => e.target === e.currentTarget && onClose()}>
            <div className="world-explorer-book">
                <header className="world-explorer-head">
                    <i className="pi pi-compass" aria-hidden="true" />
                    <div>
                        <h2 id="world-explorer-title">{t('world.explorer.title')}</h2>
                        <p>{t('world.explorer.since', { date: since })}</p>
                    </div>
                    <button type="button" className="btn world-explorer-close" onClick={onClose} aria-label={t('world.close')}>
                        <i className="pi pi-times" aria-hidden="true" />
                    </button>
                </header>
                <ul className="world-explorer-tiles">
                    {tiles.map(([icon, value, label]) => (
                        <li key={icon}>
                            <i className={`pi ${icon}`} aria-hidden="true" />
                            <strong>{value}</strong>
                            <span>{label}</span>
                        </li>
                    ))}
                </ul>
                <section className="world-explorer-section">
                    <h3>
                        <i className="pi pi-leaf" aria-hidden="true" /> {t('world.explorer.animalsTitle')}
                        <span className="world-explorer-count">{t('world.explorer.kinds', { n: animalsSeen, of: EXPLORER_ANIMALS.length, total: num(sumOf(log.seen, EXPLORER_ANIMALS)) })}</span>
                    </h3>
                    <ul className="world-explorer-chips">
                        {EXPLORER_ANIMALS.map((a) => {
                            const n = log.seen[a] ?? 0;
                            return n ? (
                                <li key={a}>
                                    {t(`world.explorer.animals.${a}`)} <b>{num(n)}</b>
                                </li>
                            ) : (
                                <li key={a} className="unseen" aria-label={t('world.explorer.unseen')}>
                                    ? ? ?
                                </li>
                            );
                        })}
                    </ul>
                </section>
                <div className="world-explorer-columns">
                    <section className="world-explorer-section">
                        <h3>
                            <i className="pi pi-ship" aria-hidden="true" /> {t('world.explorer.skyTitle')}
                        </h3>
                        {rows(EXPLORER_VISITORS.map((v) => [t(`world.explorer.visitors.${v}`), log.seen[v] ?? 0]))}
                    </section>
                    <section className="world-explorer-section">
                        <h3>
                            <i className="pi pi-star" aria-hidden="true" /> {t('world.explorer.partyTitle')}
                        </h3>
                        {rows([
                            ...EXPLORER_FIREWORKS.map((f): [string, number] => [t(`world.explorer.fireworks.${f}`), log.seen[`firework_${f}`] ?? 0]),
                            [t('world.explorer.celebration'), log.seen.celebration ?? 0],
                        ])}
                    </section>
                    <section className="world-explorer-section">
                        <h3>
                            <i className="pi pi-mouse" aria-hidden="true" /> {t('world.explorer.clicksTitle')}
                        </h3>
                        {rows([
                            [t('world.explorer.clicks'), clicks],
                            [t('world.explorer.chests', { of: 3 }), chests],
                            [t('world.explorer.horns'), log.clicks.horn ?? 0],
                            [t('world.explorer.greets'), log.clicks.greet ?? 0],
                        ])}
                    </section>
                    <section className="world-explorer-section">
                        <h3>
                            <i className="pi pi-keyboard" aria-hidden="true" /> {t('world.explorer.wordsTitle')}
                        </h3>
                        {words.length ? (
                            <>
                                {rows([
                                    [t('world.explorer.words'), sumOf(log.words)],
                                    [t('world.explorer.wordKinds'), words.length],
                                ])}
                                <p className="world-explorer-longest">
                                    {t('world.explorer.longest')} <b>{[...longest].map(capital).join('')}</b>
                                </p>
                            </>
                        ) : (
                            <p className="world-explorer-secret">{t('world.explorer.wordsHint')}</p>
                        )}
                    </section>
                </div>
                <p className="world-explorer-note">{t('world.explorer.local')}</p>
            </div>
        </div>
    );
}
