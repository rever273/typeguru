import type { RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import type { WorldFigures, WorldWallet } from '@typeguru/contracts';

/** the bar above TypeWorld: the world's figures, the people online, one's points (with the details behind them) and the way back to practice */
export function WorldBar({ figures, online, wallet, fmt, details, onToggleDetails, practiceKey, practiceButton, onPractice }: {
    figures: WorldFigures | undefined;
    online: number | null;
    wallet: WorldWallet;
    fmt: (n: number) => string;
    details: boolean;
    onToggleDetails: () => void;
    /** its shortcut, as the page shows it */
    practiceKey: string;
    practiceButton: RefObject<HTMLButtonElement | null>;
    onPractice: () => void;
}) {
    const { t } = useTranslation();
    return (
        <header className="world-bar">
            <h1 className="world-title">{t('world.title')}</h1>
            <dl className="world-figures" aria-label={t('world.figuresLabel')}>
                {figures &&
                    (
                        [
                            ['land', 'pi-map'],
                            ['blocks', 'pi-blocks'],
                            ['typed', 'pi-keyboard'],
                            ['builders', 'pi-users'],
                        ] as const
                    ).map(([k, icon]) => (
                        <div key={k} title={t(`world.figureHint.${k}`)}>
                            <dt>
                                <i className={`pi ${icon}`} aria-hidden="true" /> {t(`world.figure.${k}`)}
                            </dt>
                            <dd>{fmt(figures[k])}</dd>
                        </div>
                    ))}
                {online !== null && (
                    <div title={t('world.figureHint.online')} data-testid="world-online">
                        <dt>
                            <span className="world-online-dot" aria-hidden="true" /> {t('world.figure.online')}
                        </dt>
                        <dd>{fmt(online)}</dd>
                    </div>
                )}
            </dl>
            <div className="world-wallet">
                <button
                    type="button"
                    className="btn world-points"
                    onClick={onToggleDetails}
                    aria-expanded={details}
                    title={t('world.detailsShow')}
                >
                    <i className="pi pi-star-fill" aria-hidden="true" />
                    <span>{t('world.yourPoints')}</span>
                    <strong data-testid="world-balance">{fmt(wallet.balance)}</strong>
                </button>
                <button ref={practiceButton} type="button" className="btn btn-primary" onClick={onPractice} title={`${t('world.practice')} (${practiceKey})`}>
                    <i className="pi pi-play-circle" aria-hidden="true" /> {t('world.practice')}
                </button>
            </div>
            {details && (
                <dl className="world-details">
                    {(
                        [
                            ['earned', 'pi-wallet'],
                            ['buildSpent', 'pi-hammer'],
                            ['destroySpent', 'pi-pickaxe'],
                            ['built', 'pi-plus-circle'],
                            ['destroyed', 'pi-minus-circle'],
                        ] as const
                    ).map(([k, icon]) => (
                        <div key={k}>
                            <dt>
                                <i className={`pi ${icon}`} aria-hidden="true" /> {t(`world.detail.${k}`)}
                            </dt>
                            <dd>{fmt(wallet[k])}</dd>
                        </div>
                    ))}
                    {figures && (
                        <>
                            <div>
                                <dt>
                                    <i className="pi pi-building" aria-hidden="true" /> {t('world.figure.builtTotal')}
                                </dt>
                                <dd>{fmt(figures.builtTotal)}</dd>
                            </div>
                            <div>
                                <dt>
                                    <i className="pi pi-trash" aria-hidden="true" /> {t('world.figure.destroyedTotal')}
                                </dt>
                                <dd>{fmt(figures.destroyedTotal)}</dd>
                            </div>
                        </>
                    )}
                    {/* <p className="muted world-earn">{t("world.earnHint")}</p> */}
                </dl>
            )}
        </header>
    );
}
