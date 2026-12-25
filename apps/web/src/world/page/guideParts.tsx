import { useTranslation } from 'react-i18next';
import { GUIDE_MODES, type GuideMode } from '../guide';
import { wheelLayer } from '../wheelGuard';

/** what the panels of a building plan share: a person's own guide (WorldGuidePanel) and the community build (WorldCommunity) */

/** folds the panel to its title and back */
export function GuideFold({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
    const { t } = useTranslation();
    return (
        <button type="button" className="btn" onClick={onToggle} aria-expanded={!collapsed} aria-label={t(collapsed ? 'world.guide.expand' : 'world.guide.collapse')} title={t(collapsed ? 'world.guide.expand' : 'world.guide.collapse')}>
            <i className={`pi ${collapsed ? 'pi-chevron-up' : 'pi-chevron-down'}`} aria-hidden="true" />
        </button>
    );
}

/** one line of progress: its name, the bar and the numbers */
export function GuideProgress({ label, done, total, width, format = (v) => v }: { label: string; done: number; total: number; width: string; format?: (n: number) => string | number }) {
    return (
        <li>
            <span>{label}</span>
            <span className="world-guide-bar" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label={label}>
                <i style={{ width }} />
            </span>
            <span className="muted">
                {format(done)}/{format(total)}
            </span>
        </li>
    );
}

/** how much of the plan is shown; one layer of it is picked in the list or with the wheel over it */
export function GuideModes({ mode, layers, layer, onMode, onLayer }: { mode: GuideMode; layers: number[]; layer: number | null; onMode: (m: GuideMode) => void; onLayer: (y: number) => void }) {
    const { t } = useTranslation();
    return (
        <div className="world-guide-modes" role="group" aria-label={t('world.guide.modes')}>
            {GUIDE_MODES.map((m) => (
                <button key={m} type="button" className={`btn ${mode === m ? 'btn-primary' : ''}`} aria-pressed={mode === m} onClick={() => onMode(m)}>
                    {t(`world.guide.mode.${m}`)}
                </button>
            ))}
            {mode === 'layer' && layers.length > 0 && (
                <select value={layer ?? ''} data-wheel-step onWheel={(e) => wheelLayer(e.deltaY, layers, layer, onLayer)} onChange={(e) => onLayer(Number(e.target.value))} aria-label={t('world.guide.layer')}>
                    {layers.map((y) => (
                        <option key={y} value={y}>
                            {t('world.guide.layerN', { n: y })}
                        </option>
                    ))}
                </select>
            )}
        </div>
    );
}
