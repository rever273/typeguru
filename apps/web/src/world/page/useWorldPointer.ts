import { useRef, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import type { WorldHomeState, WorldState } from '@typeguru/contracts';
import { isNameBoard, TREE_STAGE_CHARS, treeStage, wallBehind } from '@typeguru/core';
import { playBlockSound } from '../blockSounds';
import type { Hover, WorldEngine } from '../engine';
import { interactionOf } from '../interactions';
import { isPendingId } from '../sync';
import { mailboxFactFor, mailboxFacts } from '../mailboxFacts';
import { towerSnapshot } from '../towerFeed';
import type { BlockTip } from './useBlockTip';
import type { Planting } from './usePlanting';
import { anchorOf, type useTryOnMap } from './useTryOnMap';
import type { useWorldChanges } from '../useWorldChanges';
import type { WorldListeners } from './useWorldEngine';
import type { WorldPlots } from './useWorldPlots';
import { sameValue, type HoverLine, type LiveView, type Notice, type Target } from '../worldPageConfig';
import { playClickSound } from '../worldSounds';
import { currentLocale } from '../../i18n';

/**
 * What the pointer over the map does: the line, the tip and the price of the place under it, and what a click or a tap there means (asked in
 * turn: an administrator's question, a tree, a plaque, a name board, a piece that reacts, a place for a tree, a design being tried, a change).
 */
export function useWorldPointer({ engineRef, host, stage, state, live, soundRef, listeners: { onHover, onClick }, lastHover, cursor, tagEl, tip, home, plots, planting, plantOpen, tryingRef, tryOut, changes, adminOpen, pending, setPending, setAdminPlace, setPlaqueKey, setSignId, setHoverLine, show }: {
    engineRef: RefObject<WorldEngine | null>;
    host: RefObject<HTMLElement | null>;
    stage: RefObject<HTMLElement | null>;
    state: WorldState | null;
    live: RefObject<LiveView>;
    soundRef: RefObject<boolean>;
    listeners: Pick<WorldListeners, 'onHover' | 'onClick'>;
    lastHover: RefObject<Hover>;
    /** where the pointer is over the map, and the price tag beside it */
    cursor: RefObject<{ x: number; y: number } | null>;
    tagEl: RefObject<HTMLElement | null>;
    tip: BlockTip;
    home: WorldHomeState | null;
    plots: WorldPlots;
    planting: Planting;
    plantOpen: boolean;
    tryingRef: RefObject<boolean>;
    tryOut: Pick<ReturnType<typeof useTryOnMap>, 'follow' | 'putDown'>;
    changes: Pick<ReturnType<typeof useWorldChanges>, 'act' | 'placeTag' | 'preview' | 'targetOf'>;
    adminOpen: boolean;
    pending: Target | null;
    setPending: (target: Target) => void;
    setAdminPlace: (at: { x: number; z: number }) => void;
    setPlaqueKey: (key: string) => void;
    setSignId: (id: number) => void;
    setHoverLine: (line: HoverLine | null) => void;
    show: (n: Notice) => void;
}) {
    const { t } = useTranslation();
    const { setTipId, tipPos, tipEl, placeTip } = tip;
    const { plotTrees, plotPlaques } = plots;
    const { plantSpots, setPlantCell } = planting;
    const { follow, putDown } = tryOut;
    const { act, placeTag, preview, targetOf } = changes;
    /** where the last press on the map was (a tap's details are shown there) */
    const tapAt = useRef({ x: 0, y: 0 });
    /** what the last tap chose its cell by: looked at again when the block or its turn is changed after the tap */
    const tapped = useRef<Hover>(null);
    const [treeTip, setTreeTip] = useState<Notice | null>(null);
    const hoverTree = useRef<{x: number; z: number} | undefined>(undefined);
    const treeInfo = (cell?: {x:number;z:number}): Notice | undefined => {
        if (cell && !tryingRef.current && !plantOpen) {
            const tree = plotTrees.find(p => p.x === cell.x && p.z === cell.z);
            if (tree) {
                const mine = home?.tree?.x === cell.x && home.tree.z === cell.z;
                const chars = mine ? state?.progress.chars : undefined;
                const stage = Math.max(tree.stage, treeStage(chars ?? 0));
                const next = TREE_STAGE_CHARS[stage + 1];
                const remaining = next !== undefined && chars !== undefined && treeStage(chars) === stage ? next - chars : undefined;
                return {
                    key: next === undefined ? 'world.plant.full' : remaining === undefined ? 'world.plant.threshold' : 'world.plant.remaining',
                    values: {
                        species: t(`world.plant.sp.${tree.species}`), stage: stage + 1, total: TREE_STAGE_CHARS.length,
                        next: next?.toLocaleString(currentLocale()), left: remaining?.toLocaleString(currentLocale()),
                    },
                    tone: 'info',
                };
            }
        }
    };
    onHover.current = (h, at, tree) => {
        if (at || !h) hoverTree.current = tree;
        const looking = live.current.mode === 'build' && !live.current.typeId;
        const info = looking ? treeInfo(hoverTree.current) : undefined;
        setTreeTip(prev => sameValue(prev, info ?? null) ? prev : info ?? null);
        lastHover.current = h;
        // a design tried on the map follows the pointer; building is paused while it is shown
        if (tryingRef.current) {
            follow(h);
            return;
        }
        if (at) {
            const rect = stage.current?.getBoundingClientRect();
            cursor.current = { x: at.x - (rect?.left ?? 0), y: at.y - (rect?.top ?? 0) };
            if (tagEl.current) placeTag(tagEl.current);
        } else if (!h) cursor.current = null;
        if (info) {
            if (cursor.current) tipPos.current = cursor.current;
            if (tipEl.current) placeTip(tipEl.current);
            setTipId(null);
            host.current?.classList.add('interactive');
            preview(null);
            setHoverLine({ key: info.key, values: info.values, bad: false });
            return;
        }
        // looking around (no block chosen): the block under the cursor tells who built it and when
        // a hover re-run by the page (no pointer position, e.g. when the block's details arrive) keeps the tip where it is
        if (live.current.mode === 'build' && !live.current.typeId && h?.kind === 'block' && (at || cursor.current)) {
            if (at) {
                const rect = stage.current?.getBoundingClientRect();
                tipPos.current = { x: at.x - (rect?.left ?? 0), y: at.y - (rect?.top ?? 0) };
            }
            if (tipEl.current) placeTip(tipEl.current);
            setTipId((v) => (v === h.block.id ? v : h.block.id));
        } else setTipId((v) => (v === null ? v : null));
        // TG_013 stage 10: a piece that reacts to a click shows a pointer while looking around
        host.current?.classList.toggle('interactive', live.current.mode === 'build' && !live.current.typeId && h?.kind === 'block' && !!interactionOf(h.block.type));
        if (pending) return;
        preview(targetOf(h));
        // looking around (no block chosen): the cell under the pointer is named by its coordinates, to find a place by number
        if (live.current.mode === 'build' && !live.current.typeId) {
            setHoverLine(
                h?.kind === 'block'
                    ? { key: 'world.hover.look', values: { name: t(`worldBlocks.${h.block.type}`), x: h.block.x, y: h.block.y, z: h.block.z }, bad: false }
                    : h?.kind === 'water'
                      ? { key: 'world.hover.lookWater', values: { x: h.x, z: h.z }, bad: false }
                      : null,
            );
        }
    };
    /** a tap with nothing chosen: the block's details beside the finger, kept until the next tap or a move of the view (a finger has no hover) */
    const tapTip = (h: Hover) => {
        lastHover.current = h;
        const rect = stage.current?.getBoundingClientRect();
        cursor.current = tipPos.current = { x: tapAt.current.x - (rect?.left ?? 0), y: tapAt.current.y - (rect?.top ?? 0) };
        setTipId(h?.kind === 'block' ? h.block.id : null);
    };
    onClick.current = (h, touch, cell) => {
        if (h && adminOpen && live.current.mode === 'build' && !live.current.typeId && !tryingRef.current && !plantOpen) {
            setAdminPlace(h.kind === 'block' ? { x: h.block.x, z: h.block.z } : { x: h.x, z: h.z });
            return;
        }
        const info = treeInfo(cell);
        if (info) { show(info); return; }
        // a click on the wall a name plaque hangs on (with no block chosen) reads the plaque: public and read-only
        if (h?.kind === 'block' && !live.current.typeId && !tryingRef.current) {
            const hit = plotPlaques.find((p) => {
                const [dx, dz] = wallBehind(p.rot);
                return h.block.x === p.x + dx && h.block.y === p.y && h.block.z === p.z + dz;
            });
            if (hit) {
                setPlaqueKey(hit.key);
                return;
            }
        }
        // D196: looking around (nothing chosen), a click on a name board opens its text (read by anybody, written by the first account)
        if (h?.kind === 'block' && live.current.mode === 'build' && !live.current.typeId && !tryingRef.current && !plantOpen && isNameBoard(h.block.type) && !isPendingId(h.block.id)) {
            setSignId(h.block.id);
            return;
        }
        // TG_013 stage 10: looking around (nothing chosen), a click on a piece that reacts plays its small local effect; a mailbox also tells
        // one fact (its own, random, the same for an hour). A tap still shows the block's details as before.
        if (h?.kind === 'block' && live.current.mode === 'build' && !live.current.typeId && !tryingRef.current && !plantOpen && interactionOf(h.block.type)) {
            const played = engineRef.current?.interact(h.block) ?? false;
            if (played && soundRef.current && !playClickSound(interactionOf(h.block.type)!)) playBlockSound('special');
            if (h.block.type === 'mailbox') {
                const fact = mailboxFactFor(h.block.id, mailboxFacts(towerSnapshot(), state?.figures));
                if (fact) show({ key: 'world.mailbox.fact', values: { label: t(`world.mailbox.${fact.key}`), value: fact.value.toLocaleString(currentLocale()) }, tone: 'info' });
            }
            if (touch) tapTip(h);
            return;
        }
        if (plantOpen) {
            // a click on one of the highlighted yard cells chooses it as the tree's place (anything else is an ordinary click)
            const a = anchorOf(h);
            const spot = a ? plantSpots.find((p) => p.x === a.x && p.z === a.z) : undefined;
            if (spot) {
                setPlantCell(spot);
                return;
            }
        }
        if (tryingRef.current) {
            putDown(h);
            return;
        }
        // a tap with nothing chosen looks at the block (touch has no pointer to hover with)
        if (touch && live.current.mode === 'build' && !live.current.typeId) {
            tapTip(h);
            return;
        }
        const target = targetOf(h);
        if (!target) return;
        if (touch) {
            // a tap only chooses; the button below confirms (no accidental change while moving the view)
            tapped.current = h;
            setPending(target);
            preview(target);
            return;
        }
        void act(target);
    };
    return { tapAt, tapped, treeTip };
}
