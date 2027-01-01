import { useTranslation } from 'react-i18next';
import { useHotkeys } from '../hotkeys';
import type { FitReport, TryPlan } from './homeFit';
import { currentLocale } from '../i18n';

const SYMBOL = { ok: '✓', warn: '!', bad: '✕', unknown: '?' } as const;

/**
 * TG_013 stage 3: the panel of a design tried on the map. The state is always a symbol plus words (colour is never the only signal).
 * Nothing here writes anything: a guest is offered "Sign in to build", a signed-in person is told the preview is all there is yet.
 */
export function WorldTryPanel({
    full,
    pinned,
    plan,
    report,
    balance,
    signedIn,
    name,
    onRotate,
    onCancel,
    onNudge,
    onSignIn,
    onStart,
    starting,
    onGuide,
}: {
    full: boolean;
    pinned: boolean;
    plan: TryPlan;
    report: FitReport | null;
    balance: number;
    signedIn: boolean;
    name: (id: string) => string;
    onRotate: () => void;
    onCancel: () => void;
    onNudge: (dx: number, dz: number) => void;
    onSignIn: () => void;
    /** only for a home design while the account has none under way: chooses this place (protection starts with the first paid build in the footprint) */
    onStart?: () => void;
    starting?: boolean;
    /** an ordinary plan: keep it as a building guide on the map (claims nothing) */
    onGuide?: () => void;
}) {
    const { t } = useTranslation();
    const { name: keyName } = useHotkeys();
    const n = (v: number) => v.toLocaleString(currentLocale());
    const tone = report?.tone ?? 'unknown';
    return (
        <div className={`world-try ${report?.missingLand ? 'bad' : tone}`} role="region" aria-label={t('world.try.label')}>
            <div className="world-try-head" role="status" aria-live="polite">
                <strong>
                    <span className="world-try-symbol" aria-hidden="true">
                        {SYMBOL[tone]}
                    </span>{' '}
                    {t(`world.try.status.${tone}`)}
                </strong>
                <span className="muted">{t('world.try.size', { w: plan.size.width, d: plan.size.depth, h: plan.size.height })}</span>
            </div>
            {report && (
                <ul className="world-try-lines">
                    {report.tone === 'ok' && <li>{t('world.try.okText')}</li>}
                    {report.tone === 'unknown' && <li>{t('world.try.unknownText')}</li>}
                    {report.obstructions.map((o, i) => (
                        <li key={i} className="bad">
                            {t(o.kind === 'plot' ? 'world.home.errors.plot' : o.kind === 'ground' ? 'world.errors.ON_GROUND_ONLY' : `world.try.in.${o.kind}`, { name: o.type ? name(o.type) : '', x: o.x, y: o.y, z: o.z })}
                        </li>
                    ))}
                    {report.missingLand > 0 && <li>{t('world.try.land', { n: report.missingLand, cost: n(report.cost.land) })}</li>}
                    {report.detached > 0 && <li>{t('world.try.detached')}</li>}
                    {report.missingYard > 0 && <li>{t('world.try.yardWater', { n: report.missingYard })}</li>}
                    <li>{t('world.try.blocks', { left: report.blocks.left, total: report.blocks.total })}</li>
                    <li>{t('world.try.cost', { total: n(report.cost.total), balance: n(balance) })}</li>
                    <li>{report.missingCharacters > 0 ? t('world.try.short', { n: n(report.missingCharacters) }) : t('world.try.afford')}</li>
                    {report.tree !== 'none' && <li>{t(`world.try.tree.${report.tree}`)}</li>}
                </ul>
            )}
            <p className="muted world-try-hint">{report?.missingLand ? t('world.try.warnText', { n: report.missingLand }) : t(pinned ? 'world.try.pinned' : 'world.try.hint', { rotate: keyName('world', 'rotate'), cancel: keyName('world', 'cancel') })}</p>
            <div className="world-try-actions">
                <button type="button" className="btn" onClick={onRotate} disabled={starting} title={t('world.rotateHint', { key: keyName('world', 'rotate') })}>
                    <i className="pi pi-turn-block" aria-hidden="true" /> {t('world.try.rotate')}
                </button>
                <span className="world-try-nudge" role="group">
                    <button type="button" className="btn" onClick={() => onNudge(-1, 0)} aria-label={t('world.try.nudge.left')} title={t('world.try.nudge.left')}>
                        ◀
                    </button>
                    <button type="button" className="btn" onClick={() => onNudge(0, -1)} aria-label={t('world.try.nudge.up')} title={t('world.try.nudge.up')}>
                        ▲
                    </button>
                    <button type="button" className="btn" onClick={() => onNudge(0, 1)} aria-label={t('world.try.nudge.down')} title={t('world.try.nudge.down')}>
                        ▼
                    </button>
                    <button type="button" className="btn" onClick={() => onNudge(1, 0)} aria-label={t('world.try.nudge.right')} title={t('world.try.nudge.right')}>
                        ▶
                    </button>
                </span>
            </div>
            <div className="world-try-confirm">
                <button type="button" className="btn" onClick={onCancel} disabled={starting} title={`${t('world.try.cancel')} (${keyName('world', 'cancel')})`}>
                    <i className="pi pi-times" aria-hidden="true" /> {t('world.try.cancel')}
                </button>
                {!signedIn && (
                    <button type="button" className="btn btn-primary" onClick={onSignIn}>
                        <i className="pi pi-sign-in" aria-hidden="true" /> {t('world.try.signIn')}
                    </button>
                )}
                {signedIn && onStart && (
                    <button type="button" className="btn btn-primary" onClick={onStart} disabled={full || starting || !pinned || report?.tone !== 'ok'}>
                        <i className="pi pi-home" aria-hidden="true" /> {t('world.home.start')}
                    </button>
                )}
                {onGuide && (
                    <button type="button" className="btn btn-primary" onClick={onGuide} disabled={full || !pinned || report?.tone !== 'ok'}>
                        <i className="pi pi-check-circle" aria-hidden="true" /> {t('world.guide.keep')}
                    </button>
                )}
            </div>
            {full && <strong>{t('world.guide.limit')}</strong>}
            {signedIn && onStart && <small className="muted">{t('world.home.startNote')}</small>}
            {onGuide && <small className="muted">{t('world.guide.keepNote')}</small>}
        </div>
    );
}
