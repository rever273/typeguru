import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { HomeRecipe } from '@typeguru/core';
import type { WorldEngine } from './engine';
import { GoalButton, type GoalControl } from './goals/GoalButton';
import { WorldHome } from './WorldHome';
import { INITIAL_IDEA_COUNT, ideaCost, ideaSize, ideasOfTab, type IdeaTab } from './ideas';
import { currentLocale } from '../i18n';

const TABS: IdeaTab[] = ['home', 'simple', 'complex'];

/** pictures already drawn (the plans never change while the page is open) */
const small = new Map<string, string>();

const LOAD_BATCH = 3;

export function WorldIdeas({ featured, goal, engine, initialTab = 'home', recipe, onRecipe, onTry, onClose, homeCard, cancelChoice, projects, communityCard }: { communityCard?: (tab: IdeaTab) => ReactNode; featured?: string; goal: GoalControl; projects?: ReactNode; cancelChoice?: ReactNode; homeCard?: ReactNode; engine: WorldEngine; initialTab?: IdeaTab; recipe: HomeRecipe; onRecipe: (r: HomeRecipe) => void; onTry: (target: { kind: 'home' } | { kind: 'idea'; id: string }) => void; onClose: () => void }) {
    const { t } = useTranslation();
    const [, setDrawn] = useState(0);

    const [tab, setTab] = useState<IdeaTab>(initialTab);
    const [visibleCount, setVisibleCount] = useState(INITIAL_IDEA_COUNT);
    const [pinned] = useState(() => featured ?? (goal.goal?.project.kind === 'idea' ? goal.goal.project.id : null));
    const tabIdeas = ideasOfTab(tab);
    if (pinned) tabIdeas.sort((a,b) => Number(b.id === pinned) - Number(a.id === pinned));
    const box = useRef<HTMLDivElement | null>(null);
    const listEnd = useRef<HTMLDivElement | null>(null);
    useLayoutEffect(() => {
        if (box.current) box.current.scrollTop = 0;
        setVisibleCount(INITIAL_IDEA_COUNT);
    }, [tab]);

    useEffect(() => {
        const root = box.current;
        const end = listEnd.current;
        if (tab === 'home' || !root || !end) return;
        const observer = new IntersectionObserver(([entry]) => {
            if (!entry?.isIntersecting) return;
            observer.disconnect();
            setVisibleCount((count) => Math.min(count + LOAD_BATCH, tabIdeas.length));
        }, { root, rootMargin: '0px 0px 120px 0px' });
        observer.observe(end);
        return () => observer.disconnect();
    }, [tab, visibleCount, tabIdeas.length]);

    // the pictures, one at a time so the page stays responsive
    useEffect(() => {
        if (tab === 'home') return;
        const visible = tabIdeas.slice(0, visibleCount);
        let timer: ReturnType<typeof setTimeout> | null = null;
        const next = () => {
            const idea = visible.find((i) => !small.has(i.id));
            if (!idea) return;
            small.set(idea.id, engine.preview(idea.blocks, 500, 350));
            setDrawn((n) => n + 1);
            timer = setTimeout(next, 16);
        };
        timer = setTimeout(next, 0);
        return () => {
            if (timer) clearTimeout(timer);
        };
    }, [engine, visibleCount, tabIdeas, tab]);

    return (
        <div className="world-ideas world-designer" role="dialog" aria-label={t('world.ideas.title')}>
            <div className="world-admin-head">
                <strong>
                    <i className="pi pi-lightbulb" aria-hidden="true" /> {t('world.ideas.title')}
                </strong>
                {projects}
                <button type="button" className="btn" onClick={onClose} aria-label={t('world.close')}>
                    <i className="pi pi-times" aria-hidden="true" />
                </button>
            </div>
                    <div className="world-ideas-tabs" role="tablist" aria-label={t('world.ideas.title')}>
                        {TABS.map((id) => (
                            <button
                                key={id}
                                type="button"
                                role="tab"
                                id={`world-ideas-tab-${id}`}
                                aria-selected={tab === id}
                                aria-controls="world-ideas-panel"
                                tabIndex={tab === id ? 0 : -1}
                                className={`world-ideas-tab${tab === id ? ' active' : ''}`}
                                onClick={() => setTab(id)}
                                onKeyDown={(e) => {
                                    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
                                    e.preventDefault();
                                    const next = TABS[(TABS.indexOf(id) + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length]!;
                                    setTab(next);
                                    requestAnimationFrame(() => document.getElementById(`world-ideas-tab-${next}`)?.focus());
                                }}
                            >
                                {t(`world.ideas.tabs.${id}`)}
                            </button>
                        ))}
                    </div>
                    <div ref={box} id="world-ideas-panel" role="tabpanel" aria-labelledby={`world-ideas-tab-${tab}`} className="world-ideas-panel">
                    {goal.failed && <p role="status">{t('world.goal.error')}</p>}
                    {communityCard?.(tab)}
                    {tab === 'home' ? (
                        homeCard ?? <WorldHome goal={goal} cancelChoice={cancelChoice} engine={engine} recipe={recipe} onChange={onRecipe} onTry={() => onTry({ kind: 'home' })} />
                    ) : (
                    <>
                    <p className="muted">{t(`world.ideas.tabLead.${tab}`)}</p>
                    <ul className="world-ideas-list">
                        {tabIdeas.slice(0, visibleCount).map((idea) => (
                            <li key={idea.id} data-idea={idea.id} className={featured === idea.id ? 'world-featured' : undefined}>
                                {(() => {
                                    const size = ideaSize(idea);
                                    const cost = ideaCost(idea);
                                    return (
                                        <div className="world-idea">
                                            <span className="world-idea-picture">{small.has(idea.id) ? <img src={small.get(idea.id)} alt="" /> : <span className="world-idea-wait" />}</span>
                                            <span className="world-idea-text">
                                                <strong>{t(`world.ideas.items.${idea.id}.name`)}</strong>
                                                <span>{t(`world.ideas.items.${idea.id}.desc`)}</span>
                                                <button type="button" className="world-idea-try" onClick={() => onTry({ kind: 'idea', id: idea.id })}
                                                    aria-label={t('world.ideas.stats.try') + ': ' + t('world.ideas.items.' + idea.id + '.name')}>
                                                    <i className="pi pi-map" aria-hidden="true" /> {t('world.ideas.stats.try')}
                                                </button>
                                            </span>
                                            <span className="world-idea-stats">
                                                <span>
                                                    <small>{t('world.ideas.stats.points')}</small>
                                                    <b title={t('world.goal.basePrice')}>{cost.points.toLocaleString(currentLocale())}</b>
                                                </span>
                                                <span>
                                                    <small>{t('world.ideas.stats.blocks')}</small>
                                                    <b>{cost.blocks.toLocaleString(currentLocale())}</b>
                                                </span>
                                                <span>
                                                    <small>{t('world.ideas.stats.size')}</small>
                                                    <b>{t('world.ideas.stats.sizeValue', { w: size.width, d: size.depth, h: size.height })}</b>
                                                </span>
                                                <GoalButton control={goal} project={{ kind: 'idea', id: idea.id }} />
                                            </span>
                                        </div>
                                    );
                                })()}
                            </li>
                        ))}
                    </ul>
                    {visibleCount < tabIdeas.length && <div ref={listEnd} aria-hidden="true" />}
                    </>
                    )}
                    </div>
        </div>
    );
}
