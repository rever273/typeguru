import { useLayoutEffect, type RefObject } from 'react';

const GAP = 10;

/**
 * D218: the panels over the map keep clear of each other at any size of the map, measured instead of guessed. The bottom left stack (home,
 * guides, the community build) stands beside the tool bar when both fit in one row, else above it, whatever number of rows the bar takes;
 * the note at the top moves to the right of the top left buttons where its middle place would cover them. Only sizes that do not depend on
 * the result are read, so a change never starts a loop.
 */
export function useStageLayout(stage: RefObject<HTMLElement | null>, on: boolean): void {
    useLayoutEffect(() => {
        const el = stage.current;
        if (!on || !el) return;
        const part = (name: string) => el.querySelector<HTMLElement>(`:scope > .${name}`);
        let last = '';
        const measure = () => {
            const tools = part('world-tools');
            const stack = part('world-left-stack');
            const corner = part('world-admin-tools');
            const note = part('world-guest');
            const groups = tools ? [...tools.querySelectorAll<HTMLElement>(':scope > .world-tool-group')] : [];
            const bar = groups.reduce((sum, g) => sum + g.offsetWidth, 0) + GAP * Math.max(0, groups.length - 1);
            const stackWidth = stack ? Math.max(0, ...[...stack.children].map((c) => (c as HTMLElement).offsetWidth)) : 0;
            const beside = stackWidth > 0 && stackWidth + bar + GAP * 4 <= el.clientWidth;
            const cornerWidth = corner?.offsetWidth ?? 0;
            const side = !!note && cornerWidth > 0 && note.scrollWidth / 2 + cornerWidth + GAP * 2 > el.clientWidth / 2;
            const next = [tools?.offsetHeight ?? 0, stackWidth, cornerWidth, beside, side].join();
            if (next === last) return;
            last = next;
            el.style.setProperty('--tools-h', `${tools?.offsetHeight ?? 0}px`);
            el.style.setProperty('--stack-w', `${stackWidth}px`);
            el.style.setProperty('--corner-w', `${cornerWidth}px`);
            el.classList.toggle('world-stack-beside', beside);
            el.classList.toggle('world-note-side', side);
        };
        const sizes = new ResizeObserver(measure);
        const watch = () => {
            sizes.disconnect();
            sizes.observe(el);
            for (const name of ['world-tools', 'world-left-stack', 'world-admin-tools', 'world-guest']) {
                const box = part(name);
                if (!box) continue;
                sizes.observe(box);
                for (const child of box.children) sizes.observe(child);
            }
            measure();
        };
        // panels come and go inside these boxes; anything deeper changes their size, which the size observer sees
        const parts = new MutationObserver(watch);
        parts.observe(el, { childList: true });
        for (const name of ['world-tools', 'world-left-stack', 'world-admin-tools']) {
            const box = part(name);
            if (box) parts.observe(box, { childList: true });
        }
        watch();
        return () => {
            sizes.disconnect();
            parts.disconnect();
        };
    }, [stage, on]);
}
