import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Mode } from '../worldPageConfig';

/** the palette beside the map: the two tools and the button that folds it; what is under them (search, tabs, cards) comes as children */
export function WorldPalette({ mode, open, onBuild, onDestroy, onToggle, children }: {
    mode: Mode;
    open: boolean;
    onBuild: () => void;
    onDestroy: () => void;
    onToggle: () => void;
    children: ReactNode;
}) {
    const { t } = useTranslation();
    return (
        <aside className="world-palette" aria-label={t('world.paletteLabel')}>
            <div className="world-modes" role="radiogroup" aria-label={t('world.modeLabel')}>
                <button
                    type="button"
                    role="radio"
                    aria-checked={mode === 'build'}
                    className={`world-mode${mode === 'build' ? ' on' : ''}`}
                    onClick={onBuild}
                    title={`${t('world.build')} (B)`}
                >
                    <i className="pi pi-hammer" aria-hidden="true" /> {t('world.build')}
                </button>
                <button
                    type="button"
                    role="radio"
                    aria-checked={mode === 'destroy'}
                    className={`world-mode world-mode-destroy${mode === 'destroy' ? ' on' : ''}`}
                    onClick={onDestroy}
                    title={`${t('world.destroy')} (X)`}
                >
                    <i className="pi pi-pickaxe" aria-hidden="true" /> {t('world.destroy')}
                </button>
                <button
                    type="button"
                    className="world-collapse"
                    onClick={onToggle}
                    aria-expanded={open}
                    aria-label={t('world.togglePalette')}
                >
                    <i className={`pi ${open ? 'pi-chevron-up' : 'pi-chevron-down'}`} aria-hidden="true" />
                </button>
            </div>
            {children}
        </aside>
    );
}
