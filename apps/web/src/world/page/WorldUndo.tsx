import { useTranslation } from 'react-i18next';
import { useHotkeys } from '../../hotkeys';

/** the Undo button over the tools: what it takes back and the seconds left (D243) */
export function WorldUndo({ undo, onUndo }: { undo: { kind: 'build' | 'destroy'; left: number; count: number }; onUndo: () => void }) {
    const { t } = useTranslation();
    const { name } = useHotkeys();
    return (
        <div className="world-undo" role="status">
            <button type="button" className="btn" onClick={onUndo} title={name('world', 'undo')}>
                <i className="pi pi-undo" aria-hidden="true" />{' '}
                {undo.kind === 'destroy'
                    ? t(undo.count > 1 ? 'world.undoDestroyMany' : 'world.undoDestroy', { seconds: undo.left, count: undo.count })
                    : undo.count > 1
                      ? t('world.undoMany', { seconds: undo.left, count: undo.count })
                      : t('world.undo', { seconds: undo.left })}
            </button>
        </div>
    );
}
