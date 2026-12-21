import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { GUIDE_MODES, paletteChoices, type GuideMode, type GuideView } from './guide';
import type { TryPlan } from './homeFit';
import { wheelLayer } from './wheelGuard';

/**
 * TG_013 stage 5: the building guide's panel. One collapsible, dismissible box: progress by phase, what to place next and why something
 * is unmet, the cost left after the balance, and the way to practise and come back. It only describes; it never places or buys anything.
 */
export function WorldGuidePanel({
    plan,
    basePlan,
    view,
    mode,
    collapsed,
    home,
    balance,
    palette,
    milestone,
    name,
    onMode,
    onLayer,
    onCollapse,
    onClose,
    onShow,
    onShowWrong,
    onPalette,
    onPractise,
    onDismissMilestone,
    onMaterial,
    extra,
}: {
    plan: TryPlan;
    /** the plan before the palette: its materials are the choices (a swapped one keeps its original row) */
    basePlan?: TryPlan;
    view: GuideView;
    mode: GuideMode;
    collapsed: boolean;
    /** the guide of the account's own home: it cannot be closed (it is hidden instead) and the server holds the count */
    home: boolean;
    balance: number;
    palette: Record<string, string>;
    milestone: boolean;
    name: (id: string) => string;
    onMode: (m: GuideMode) => void;
    onLayer: (y: number) => void;
    onCollapse: () => void;
    onClose: () => void;
    onShow: () => void;
    /** the camera goes to the first block the plan does not accept */
    onShowWrong: () => void;
    onPalette?: (from: string, to: string) => void;
    onPractise: () => void;
    onDismissMilestone: () => void;
    /** a click on a material's name puts it into the palette's search */
    onMaterial: (label: string) => void;
    /** the planting step, shown once the structure stands */
    extra?: ReactNode;
}) {
    const { t } = useTranslation();
    const n = (v: number) => v.toLocaleString();
    const { phases, report, next } = view;
    /** a material name that searches the palette for itself on a click */
    const copyMaterial = (label: string) => <button type="button" className="world-guide-material" title={t('world.guide.findMaterial')} onClick={() => onMaterial(label)} />;
    const phaseRow = (key: 'land' | 'structure' | 'planting') => {
        const p = phases[key];
        if (!p.total) return null;
        const pct = Math.round((p.done / p.total) * 100);
        return (
            <li key={key}>
                <span>{t(`world.guide.phase.${key}`)}</span>
                <span className="world-guide-bar" role="progressbar" aria-valuemin={0} aria-valuemax={p.total} aria-valuenow={p.done} aria-label={t(`world.guide.phase.${key}`)}>
                    <i style={{ width: `${pct}%` }} />
                </span>
                <span className="muted">
                    {p.done}/{p.total}
                </span>
            </li>
        );
    };
    const choices = onPalette && !home ? paletteChoices(basePlan ?? plan) : [];
    const remaining = report.cost.total;
    return (
        <div className={`world-guide ${collapsed ? 'collapsed' : ''}`} role="region" aria-label={t('world.guide.label')}>
            <div className="world-guide-head">
                <strong>{home ? t('world.guide.titleHome') : t(`world.ideas.items.${plan.id}.name`)}</strong>
                <span className="world-guide-head-actions">
                    <button type="button" className="btn" onClick={onCollapse} aria-expanded={!collapsed} aria-label={t(collapsed ? 'world.guide.expand' : 'world.guide.collapse')} title={t(collapsed ? 'world.guide.expand' : 'world.guide.collapse')}>
                        <i className={`pi ${collapsed ? 'pi-chevron-up' : 'pi-chevron-down'}`} aria-hidden="true" />
                    </button>
                    <button type="button" className="btn" onClick={onClose} aria-label={t('world.guide.hide')} title={t('world.guide.hide')}>
                        <i className="pi pi-times" aria-hidden="true" />
                    </button>
                </span>
            </div>
            {!collapsed && (
                <>
                    {milestone && (
                        <p className="world-guide-milestone" role="status">
                            {t('world.guide.milestone')}{' '}
                            <button type="button" className="btn" onClick={onDismissMilestone}>
                                {t('world.guide.dismiss')}
                            </button>
                        </p>
                    )}
                    <ul className="world-guide-phases">
                        {phases.land.done < phases.land.total && phaseRow('land')}
                        {phaseRow('structure')}
                        {phaseRow('planting')}
                    </ul>
                    {home && <p className="muted world-guide-note">{t('world.guide.serverCounts')}</p>}
                    {report.wrong.length > 0 && (
                        <p className="world-guide-wrong" role="alert">
                            <i className="pi pi-exclamation-triangle" aria-hidden="true" /> {t('world.guide.wrong', { count: report.wrong.length })}{' '}
                            <button type="button" className="btn" onClick={onShowWrong}>
                                {t('world.guide.show')}
                            </button>
                        </p>
                    )}
                    {home && phases.planting.total > 0 && phases.structure.done < phases.structure.total && (
                        <p className="muted world-guide-note">{t('world.guide.plantLocked', { n: phases.structure.total - phases.structure.done })}</p>
                    )}
                    <p className="world-guide-next" role="status" aria-live="polite">
                        <strong>{t('world.guide.next')}</strong>{' '}
                        {next.kind === 'land' && t('world.guide.nextLand', { x: next.x, z: next.z })}
                        {next.kind === 'reach' && t('world.guide.nextReach')}
                        {next.kind === 'block' && (
                            <Trans
                                i18nKey="world.guide.nextBlock"
                                values={{ name: name(next.type), x: next.x, y: next.y, z: next.z }}
                                components={{ material: copyMaterial(name(next.type)) }}
                            />
                        )}
                        {next.kind === 'loading' && '…'}
                        {next.kind === 'blocked' && <>
                            <Trans
                                i18nKey="world.guide.nextBlocked"
                                values={{ name: name(next.type), x: next.x, y: next.y, z: next.z }}
                                components={{ material: copyMaterial(name(next.type)) }}
                            />{' '}
                            {t(`world.errors.${next.reason}`)}
                        </>}
                        {next.kind === 'tree' && t('world.guide.nextTree')}
                        {next.kind === 'done' && t('world.guide.nextDone')}
                        {('x' in next) && next.kind !== 'loading' && (
                            <>
                                {' '}
                                <button type="button" className="btn" onClick={onShow}>
                                    {t('world.guide.show')}
                                </button>
                            </>
                        )}
                    </p>
                    {next.kind === 'tree' && extra}
                    {next.kind === 'block' && next.options.length > 1 && (
                        <p className="muted world-guide-note">{t('world.guide.options', { list: next.options.slice(0, 6).map(name).join(', ') })}</p>
                    )}
                    <p className="world-guide-cost">
                        {t('world.guide.remaining', { total: n(remaining), balance: n(balance) })}{' '}
                        {report.missingCharacters > 0 ? t('world.guide.short', { n: n(report.missingCharacters) }) : t('world.guide.afford')}
                    </p>
                    {home && report.tree !== 'none' && <p className="muted world-guide-note">{t(`world.try.tree.${report.tree}`)}</p>}
                    {next.kind !== 'tree' && extra}
                    <div className="world-guide-modes" role="group" aria-label={t('world.guide.modes')}>
                        {GUIDE_MODES.map((m) => (
                            <button key={m} type="button" className={`btn ${mode === m ? 'btn-primary' : ''}`} aria-pressed={mode === m} onClick={() => onMode(m)}>
                                {t(`world.guide.mode.${m}`)}
                            </button>
                        ))}
                        {mode === 'layer' && view.layers.length > 0 && (
                            <select value={view.layer ?? ''} data-wheel-step onWheel={(e) => wheelLayer(e.deltaY, view.layers, view.layer, onLayer)} onChange={(e) => onLayer(Number(e.target.value))} aria-label={t('world.guide.layer')}>
                                {view.layers.map((y) => (
                                    <option key={y} value={y}>
                                        {t('world.guide.layerN', { n: y })}
                                    </option>
                                ))}
                            </select>
                        )}
                    </div>
                    {choices.length > 0 && (
                        <details className="world-guide-palette">
                            <summary>{t('world.guide.materials')}</summary>
                            {choices.slice(0, 6).map((c) => (
                                <label key={c.type}>
                                    <span>{name(c.type)}</span>
                                    <select value={palette[c.type] ?? c.type} onChange={(e) => onPalette!(c.type, e.target.value)}>
                                        {c.options.map((o) => (
                                            <option key={o} value={o}>
                                                {name(o)}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                            ))}
                        </details>
                    )}
                    <div className="world-try-actions">
                        <button type="button" className="btn btn-primary" onClick={onPractise}>
                            <i className="pi pi-play-circle" aria-hidden="true" /> {t('world.guide.practise')}
                        </button>
                    </div>
                </>
            )}
        </div>
    );
}
