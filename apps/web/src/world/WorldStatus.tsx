import { useTranslation } from 'react-i18next';
import { buildPrice, destroyPrice, type BlockType } from '@typeguru/core';
import type { HoverLine, Mode, Target } from './worldPageConfig';

/** the line under TypeWorld: the chosen piece and its prices, the confirmation of a change waiting for it, or what the pointer is over */
export function WorldStatus({ mode, typeId, selected, icon, name, fmt, rot, pending, hoverLine, dragRotate, onConfirm, onCancel }: {
    mode: Mode;
    typeId: string | null;
    selected: BlockType | undefined;
    icon: string | undefined;
    name: (id: string) => string;
    fmt: (n: number) => string;
    rot: number;
    pending: Target | null;
    hoverLine: HoverLine | null;
    dragRotate: boolean;
    onConfirm: () => void;
    onCancel: () => void;
}) {
    const { t } = useTranslation();
    return (
        <footer className="world-status">
            <span className="world-selected">
                {mode === 'build' && typeId && selected ? (
                    <>
                        {icon && <img src={icon} alt="" />}
                        <strong>{name(typeId)}</strong> ·{' '}
                        {selected.letters ? (
                            // D191: a rare piece shows only its letters
                            <span className="world-letters-price">{t('world.rare.price', { total: fmt(selected.letters.total), kinds: fmt(selected.letters.kinds) })}</span>
                        ) : (
                            <>
                                {t('world.priceBuild', { price: fmt(buildPrice(selected)) })} ·{' '}
                                {t('world.priceDestroy', { own: fmt(destroyPrice(selected, true)), price: fmt(destroyPrice(selected)) })}
                            </>
                        )}
                        {selected.rotatable && <> · {t('world.rotation', { deg: rot * 90 })}</>}
                    </>
                ) : mode === 'build' ? (
                    <strong>{t('world.lookingAround')}</strong>
                ) : (
                    <strong className="world-destroy-label">{t('world.destroyMode')}</strong>
                )}
            </span>
            {pending ? (
                <span className="world-confirm">
                    <button
                        type="button"
                        className={`btn ${pending.kind === 'destroy' ? 'btn-danger' : 'btn-primary'}`}
                        onClick={onConfirm}
                    >
                        {t(pending.kind === 'destroy' ? 'world.confirmDestroy' : 'world.confirmBuild')}
                    </button>
                    <button
                        type="button"
                        className="btn"
                        onClick={onCancel}
                    >
                        {t('common.cancel')}
                    </button>
                </span>
            ) : (
                <span className={`world-hover${hoverLine?.bad ? ' bad' : ''}`}>
                    {hoverLine
                        ? t(hoverLine.key, hoverLine.values ?? {}) + (hoverLine.at ? ` · ${hoverLine.at.join(', ')}` : '')
                        : t(mode === 'build' ? (typeId ? 'world.hintBuild' : 'world.hintLook') : 'world.hintDestroy', {
                              drag: t(dragRotate ? 'world.dragTurns' : 'world.dragMoves'),
                          })}
                </span>
            )}
        </footer>
    );
}
