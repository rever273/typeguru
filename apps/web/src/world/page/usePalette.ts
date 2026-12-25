import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BLOCK_TYPES, PALETTE_GROUPS, type PaletteTab } from '@typeguru/core';
import { matchesGroup, type BlockGroup } from '../goals/blockGroups';
import type { Suggestion } from '../goals/homeThemes';
import type { useDailyTask } from '../goals/useDailyTask';
import type { useWorldEngine } from './useWorldEngine';
import { SUB_ORDER } from '../worldPageConfig';

/** which blocks the palette shows (a tab, a search, the group of a task or of a yard) and which pictures the engine draws first */
export function usePalette({ daily, typeId, recent, world: { iconWish, cardsInView, wakeIcons }, release }: {
    daily: ReturnType<typeof useDailyTask>;
    typeId: string | null;
    recent: string[];
    world: Pick<ReturnType<typeof useWorldEngine>, 'iconWish' | 'cardsInView' | 'wakeIcons'>;
    /** lets go of the chosen block */
    release: () => void;
}) {
    const { t } = useTranslation();
    const [category, setCategory] = useState<PaletteTab | 'all'>('terrain');
    const [search, setSearch] = useState('');
    const [paletteOpen, setPaletteOpen] = useState(true);
    const gridRef = useRef<HTMLDivElement>(null);
    const [taskGroup, setTaskGroup] = useState<BlockGroup | null>(null);
    const [yardGroup, setYardGroup] = useState<Suggestion | null>(null);
    const group = yardGroup ?? (!daily.task?.done && daily.task?.rule.group === taskGroup ? taskGroup : null);
    const name = useCallback((id: string) => t(`worldBlocks.${id}`), [t]);
    const shown = useMemo(() => {
        const q = search.trim().toLowerCase();
        const found = BLOCK_TYPES.filter(
            (b) =>
                b.sale !== false &&
                // a secret block shows only for its exact word (the TypeGuru Easter egg)
                (!group || matchesGroup(b.id, group)) &&
                (b.secret ? q === b.secret : q ? name(b.id).toLowerCase().includes(q) || b.id.includes(q) : category === 'all' || b.tab === category),
        );
        // in the order of the tabs (the unique pieces and then the rare ones, D191, come late), a tab's headings together (D199)
        const tabs: string[] = PALETTE_GROUPS.flatMap((g) => g.tabs);
        const sub = (b: (typeof found)[number]) => (b.sub ? SUB_ORDER.indexOf(b.sub) : -1);
        return found.map((b, i) => [b, i] as const)
            .sort((x, y) => tabs.indexOf(x[0].tab) - tabs.indexOf(y[0].tab) || sub(x[0]) - sub(y[0]) || x[1] - y[1]).map(([b]) => b);
    }, [search, category, name, group]);
    useEffect(() => {
        iconWish.current = {
            first: [...(typeId ? [typeId] : []), ...(paletteOpen ? recent : [])],
            list: paletteOpen ? shown.map((block) => block.id) : [],
        };
        wakeIcons.current();
    }, [typeId, paletteOpen, recent, shown]);
    // which cards are on the screen, for the order their pictures are drawn in (the cards change only with the list)
    useEffect(() => {
        const cards = gridRef.current?.querySelectorAll<HTMLElement>('[data-block]');
        if (!cards?.length) return;
        const inView = cardsInView.current;
        const watch = new IntersectionObserver((entries) => {
            for (const card of entries) {
                const id = (card.target as HTMLElement).dataset.block!;
                if (card.isIntersecting) inView.add(id);
                else inView.delete(id);
            }
        });
        for (const card of cards) watch.observe(card);
        return () => {
            watch.disconnect();
            inView.clear();
        };
    }, [shown, paletteOpen]);
    const filterBlocks = (next: BlockGroup | null, yard: Suggestion | null = null) => {
        release();
        setPaletteOpen(true);
        setCategory('all');
        setSearch('');
        setTaskGroup(next);
        setYardGroup(yard);
    };
    // D211: a material's name in a task or a guide goes into the palette's search
    const searchFor = (label: string) => {
        release();
        setPaletteOpen(true);
        setCategory('all');
        setTaskGroup(null);
        setYardGroup(null);
        setSearch(label);
    };
    const pickTab = (tab: PaletteTab | 'all') => {
        setTaskGroup(null);
        setCategory(tab);
        setSearch('');
    };
    /** a tab opened from elsewhere on the page, whatever the palette was showing */
    const openTab = (tab: PaletteTab) => {
        pickTab(tab);
        setYardGroup(null);
        setPaletteOpen(true);
    };
    return { category, filterBlocks, gridRef, group, name, openTab, paletteOpen, pickTab, search, searchFor, setPaletteOpen, setSearch, shown, yardGroup };
}
