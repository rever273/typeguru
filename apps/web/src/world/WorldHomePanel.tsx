import { useMemo, useState, type ReactNode } from 'react';
import { planHome } from '@typeguru/core';
import type { WorldEngine } from './engine';
import { useTranslation } from 'react-i18next';
import type { WorldHomeState } from '@typeguru/contracts';

export function CompletedHomePicture({ home, engine }: { home: WorldHomeState; engine: WorldEngine | null }) {
    const { recipe, status } = home;
    const picture = useMemo(() => {
        if (status !== 'completed' || !engine || !recipe) return null;
        try {
            return engine.preview(planHome(recipe).elements, 840, 520);
        } catch {
            // A completed home can retain a recipe version this client cannot draw.
            return null;
        }
    }, [engine, recipe, status]);
    return picture ? <img className="world-completed-home-picture" src={picture} alt="" /> : null;
}

/**
 * TG_013 stage 7: the owner's home panel. Go home, continue building, a link to share, whether to open the world at home, the consent to show
 * typing highlights on the plaque.
 */
export function WorldHomePanel({
    home,
    engine,
    suggestions,
    entryHome,
    guideHidden,
    onGo,
    onContinue,
    onEntry,
    onSave,
    onCopy,
    onClose,
}: {
    home: WorldHomeState;
    engine: WorldEngine | null;
    suggestions?: ReactNode;
    entryHome: boolean;
    guideHidden: boolean;
    onGo: () => void;
    onContinue: () => void;
    onEntry: (on: boolean) => void;
    onSave: (patch: { showStats?: boolean }) => Promise<void>;
    onCopy: () => void;
    onClose: () => void;
}) {
    const { t } = useTranslation();
    const [busy, setBusy] = useState(false);
    const settings = home.settings;
    const save = async (patch: { showStats?: boolean }) => {
        setBusy(true);
        try {
            await onSave(patch);
        } finally {
            setBusy(false);
        }
    };
    return (
        <div className="world-guide world-home-panel" role="dialog" aria-label={t('world.myHome.title')}>
            <div className="world-guide-head">
                <strong>{t('world.myHome.title')}</strong>
                <button type="button" className="btn" onClick={onClose} aria-label={t('world.close')}>
                    <i className="pi pi-times" aria-hidden="true" />
                </button>
            </div>
            <CompletedHomePicture home={home} engine={engine} />
            <p className="muted">{t(`world.myHome.status.${home.status}`)}</p>
            <div className="world-try-actions">
                <button type="button" className="btn btn-primary" onClick={onGo}>
                    <i className="pi pi-home" aria-hidden="true" /> {t('world.myHome.go')}
                </button>
                {home.status !== 'completed' && guideHidden && (
                    <button type="button" className="btn" onClick={onContinue}>
                        {t('world.myHome.continue')}
                    </button>
                )}
                <button type="button" className="btn" onClick={onCopy}>
                    <i className="pi pi-link" aria-hidden="true" /> {t('world.myHome.copy')}
                </button>
            </div>
            {suggestions}
            <label className="world-home-check">
                <input type="checkbox" checked={entryHome} onChange={(e) => onEntry(e.target.checked)} /> {t('world.myHome.entry')}
            </label>
            {home.status === 'completed' && settings && (
                <>
                    <label className="world-home-check">
                        <input type="checkbox" checked={settings.showStats} disabled={busy} onChange={(e) => void save({ showStats: e.target.checked })} /> {t('world.myHome.stats')}
                    </label>
                    <p className="muted world-guide-note">{t('world.myHome.statsNote')}</p>
                </>
            )}
        </div>
    );
}
