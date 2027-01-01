import { useEffect, useRef, useState, type RefObject } from 'react';
import type { WorldBlockInfo } from '@typeguru/contracts';
import { ApiRequestError, fetchWorldBlock } from '../../api';
import { isPendingId } from '../sync';

/** the details of the blocks looked at, by id */
export type BlockInfos = Record<number, WorldBlockInfo | 'gone'>;
export type BlockTip = ReturnType<typeof useBlockTip>;

/** the tip's left edge: right of the pointer (left of it near the right edge), always whole inside a stage of this width */
export function tipLeft(x: number, width: number, tipWidth: number): number {
    const left = width - x < 260 ? x - 250 : x + 16;
    return Math.max(4, Math.min(left, width - tipWidth - 4));
}

/** the details of the block under the pointer and their place beside it */
export function useBlockTip(stage: RefObject<HTMLElement | null>, infosRef: RefObject<BlockInfos>) {
    // the block under the cursor: who built it and when (fetched after a short pause, once per block)
    const [tipId, setTipId] = useState<number | null>(null);
    const tipPos = useRef({ x: 0, y: 0 });
    const tipEl = useRef<HTMLDivElement | null>(null);
    const [infos, setInfos] = useState<BlockInfos>({});
    infosRef.current = infos;
    const asked = useRef(new Set<number>());
    // the block under the cursor: its author and time, asked for once per block after a short pause
    useEffect(() => {
        if (tipId === null || isPendingId(tipId) || infos[tipId] || asked.current.has(tipId)) return;
        const timer = setTimeout(() => {
            asked.current.add(tipId);
            fetchWorldBlock(tipId)
                .then((info) => setInfos((m) => ({ ...m, [tipId]: info })))
                .catch((e) => {
                    if (e instanceof ApiRequestError && e.status === 404) setInfos((m) => ({ ...m, [tipId]: 'gone' }));
                    else asked.current.delete(tipId);
                });
        }, 220);
        return () => clearTimeout(timer);
    }, [tipId, infos]);
    const placeTip = (el: HTMLElement) => {
        const { x, y } = tipPos.current;
        el.style.transform = `translate(${tipLeft(x, stage.current?.clientWidth ?? 0, el.offsetWidth)}px, ${y + 18}px)`;
    };
    return { tipId, setTipId, tipPos, tipEl, infos, placeTip };
}
