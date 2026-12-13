import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { WorldEngine } from './engine';
import { IDEAS, INITIAL_IDEA_COUNT, ideaSize, type Idea } from './ideas';

/** pictures already drawn (the plans never change while the page is open) */
const small = new Map<string, string>();
const large = new Map<string, string>();
const LOAD_BATCH = 3;

/**
 * D155: ideas for building: a list of plans drawn with the world's own blocks, each with the size of its base and its height. Only to look
 * at; a click shows a plan larger.
 */
export function WorldIdeas({ engine, onClose }: { engine: WorldEngine; onClose: () => void }) {
    const { t } = useTranslation();
    const [, setDrawn] = useState(0);
    const [open, setOpen] = useState<Idea | null>(null);
    const [visibleCount, setVisibleCount] = useState(INITIAL_IDEA_COUNT);
    const box = useRef<HTMLDivElement | null>(null);
    const listEnd = useRef<HTMLDivElement | null>(null);
    /** where the list was scrolled when a picture opened: back there when it closes */
    const listTop = useRef(0);
    useLayoutEffect(() => {
        if (box.current) box.current.scrollTop = open ? 0 : listTop.current;
    }, [open]);

    useEffect(() => {
        const root = box.current;
        const end = listEnd.current;
        if (open || !root || !end) return;
        const observer = new IntersectionObserver(([entry]) => {
            if (!entry?.isIntersecting) return;
            observer.disconnect();
            setVisibleCount((count) => Math.min(count + LOAD_BATCH, IDEAS.length));
        }, { root, rootMargin: '0px 0px 120px 0px' });
        observer.observe(end);
        return () => observer.disconnect();
    }, [open, visibleCount]);

    // the pictures, one at a time so the page stays responsive
    useEffect(() => {
        if (open) return;
        const visible = IDEAS.slice(0, visibleCount);
        let timer: ReturnType<typeof setTimeout> | null = null;
        const next = () => {
            const idea = visible.find((i) => !small.has(i.id));
            if (!idea) return;
            small.set(idea.id, engine.preview(idea.blocks, 300, 210));
            setDrawn((n) => n + 1);
            timer = setTimeout(next, 16);
        };
        timer = setTimeout(next, 0);
        return () => {
            if (timer) clearTimeout(timer);
        };
    }, [engine, open, visibleCount]);

    const show = (idea: Idea) => {
        if (!large.has(idea.id)) large.set(idea.id, engine.preview(idea.blocks, 720, 480));
        listTop.current = box.current?.scrollTop ?? 0;
        setOpen(idea);
    };
    const sizeOf = (idea: Idea) => {
        const s = ideaSize(idea);
        return t('world.ideas.size', { w: s.width, d: s.depth, h: s.height });
    };

    return (
        <div className="world-ideas" ref={box} role="dialog" aria-label={t('world.ideas.title')}>
            <div className="world-admin-head">
                <strong>
                    <i className="pi pi-lightbulb" aria-hidden="true" /> {t('world.ideas.title')}
                </strong>
                <button type="button" className="world-notice-close" onClick={open ? () => setOpen(null) : onClose} aria-label={t('world.close')}>
                    ×
                </button>
            </div>
            {open ? (
                <div className="world-idea-large">
                    <img src={large.get(open.id)} alt="" onClick={() => setOpen(null)} />
                    <strong>{t(`world.ideas.items.${open.id}.name`)}</strong>
                    <span className="muted">{sizeOf(open)}</span>
                    <p>{t(`world.ideas.items.${open.id}.desc`)}</p>
                </div>
            ) : (
                <>
                    <p className="muted">{t('world.ideas.lead')}</p>
                    <ul className="world-ideas-list">
                        {IDEAS.slice(0, visibleCount).map((idea) => (
                            <li key={idea.id}>
                                <button type="button" className="world-idea" onClick={() => show(idea)}>
                                    {small.has(idea.id) ? <img src={small.get(idea.id)} alt="" /> : <span className="world-idea-wait" />}
                                    <span className="world-idea-text">
                                        <strong>{t(`world.ideas.items.${idea.id}.name`)}</strong>
                                        <span className="muted">{sizeOf(idea)}</span>
                                        <span>{t(`world.ideas.items.${idea.id}.desc`)}</span>
                                    </span>
                                </button>
                            </li>
                        ))}
                    </ul>
                    {visibleCount < IDEAS.length && <div ref={listEnd} aria-hidden="true" />}
                </>
            )}
        </div>
    );
}
