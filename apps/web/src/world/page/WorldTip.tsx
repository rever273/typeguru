import type { RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import type { WorldBlockInfo } from '@typeguru/contracts';
import { currentLocale } from '../../i18n';
import type { Notice } from '../worldPageConfig';

/** the details beside the pointer: how a planted tree grows, or who built the block and when */
export function WorldTip({ tree, info, box, place }: {
    tree: Notice | null;
    /** the block's details (undefined: not a block, or not read yet) */
    info: WorldBlockInfo | 'gone' | undefined;
    box: RefObject<HTMLDivElement | null>;
    place: (el: HTMLElement) => void;
}) {
    const { t } = useTranslation();
    return (
        <div
            className="world-tip"
            role="status"
            ref={(el) => {
                box.current = el;
                if (el) place(el);
            }}
        >
            {(() => {
                if (tree) return <span data-testid="world-tree-tip">{t(tree.key, tree.values ?? {})}</span>;
                if (info === 'gone') return <span className="muted">{t('world.info.gone')}</span>;
                if (!info) return null;
                return (
                    <>
                        <strong>{t(`worldBlocks.${info.type}`)}</strong>
                        <span>
                            {info.admin
                                ? t('world.info.admin')
                                : info.community
                                ? info.creatorName
                                    ? t('world.info.communityBy', { name: info.creatorName })
                                    : t('world.info.communityGuest')
                                : info.creatorName
                                ? t('world.info.by', { name: info.creatorName })
                                : info.guest
                                ? t('world.info.guest')
                                : info.island
                                  ? t('world.info.island')
                                  : t('world.info.unknown')}
                        </span>
                        {info.open && <span>{t('world.info.open')}</span>}
                        {!info.island && (
                            <span className="muted">
                                {new Date(info.createdAt).toLocaleString(currentLocale(), { dateStyle: 'medium', timeStyle: 'short' })}
                            </span>
                        )}
                    </>
                );
            })()}
        </div>
    );
}
