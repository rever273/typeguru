import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import type { CommunityStatus } from '@typeguru/contracts';
import { fetchCommunity } from '../api';
import { currentLocale } from '../i18n';
import { BENCH, benchDue, latestMark, markBenchOffered, nextBlock, type Mark } from './communityMoment';
import { blockColor } from './blockColor';
import { lessonMeter } from './lessonMeter';
import { saveGoal } from './worldGoal';

/** the person folded the strip into the small button in the corner (D168): it stays folded in this browser until opened again */
const HIDE_KEY = 'tg_community_hidden';
const hiddenNow = (): boolean => {
    try {
        return localStorage.getItem(HIDE_KEY) === '1';
    } catch {
        return false;
    }
};

/** how long the strip's place has to hold still before it shows again */
const SETTLE_MS = 300;

/**
 * The strip stands in the page under the keyboard, whose size changes: a lesson loads, the person signs out, the layout, the keyboard or
 * the text changes size. Instead of guessing every such moment, the strip watches its own place on the page: whenever that place moves
 * it is hidden at once, and it fades in again once the place has held still for SETTLE_MS. So it may move, but it never visibly jumps.
 * It also starts hidden, so a page load shows it only where it stays.
 * `inBox`: its place in the box around it counts, not the one on the page: a card beside the words may move together with them.
 */
function useSteady(el: HTMLElement | null, inBox: boolean): boolean {
    const [steady, setSteady] = useState(false);
    useLayoutEffect(() => {
        if (!el) return;
        let last = Number.NaN;
        let timer: ReturnType<typeof setTimeout> | undefined;
        // focus mode lays the page out anew and hides the strip: its place there says nothing, so it is neither measured nor re-settled; the
        // strip comes back exactly as it left, unless its place really moved meanwhile
        const focused = () => document.body.classList.contains('typing-focus');
        const check = () => {
            if (focused()) return;
            // the place on the page, not in the window: scrolling does not move it
            const from = inBox ? el.parentElement?.getBoundingClientRect().top : undefined;
            const top = el.getBoundingClientRect().top - (from ?? -window.scrollY);
            if (Math.abs(top - last) < 1) return;
            last = top;
            setSteady(false);
            clearTimeout(timer);
            timer = setTimeout(() => setSteady(true), SETTLE_MS);
        };
        check();
        // anything above the strip that changes size changes the size of its section and of the page
        const watch = new ResizeObserver(check);
        watch.observe(document.documentElement);
        if (el.parentElement) watch.observe(el.parentElement);
        window.addEventListener('resize', check);
        const mode = new MutationObserver(() => !focused() && requestAnimationFrame(check));
        mode.observe(document.body, { attributes: true, attributeFilter: ['class'] });
        return () => {
            mode.disconnect();
            clearTimeout(timer);
            watch.disconnect();
            window.removeEventListener('resize', check);
        };
    }, [el, inBox]);
    return steady;
}

/** a share of the monument in percent; one lesson is a few thousandths of one, so a person's share shows three decimals */
const pct = (part: number, total: number, digits = 2): string => ((Math.min(part, total) / Math.max(1, total)) * 100).toFixed(digits);

/** somebody typed this recently: the strip is left as it is */
const TYPING_MS = 5000;

/** keys this soon after the end of a lesson still belong to it */
const OVERSHOOT_MS = 300;

/** the reading after a lesson waits this long once the next lesson stands: nothing may stand in the way of the next lesson */
const QUIET_MS = 2000;

/**
 * The block that this person's lessons pay for next, filled from below as far as it is paid (public/blocks holds the pictures of every
 * block of the wonders). `count`: which of their blocks it is; the next one starts empty instead of draining the last. `earned`: the
 * lesson just finished paid for a block, whose picture drops onto its place; `calm`: a key was pressed, so it fades away.
 */
function BlockPicture({ type, count, fill, earned, calm }: { type: string | undefined; count: number; fill: number; earned: string | null; calm: boolean }) {
    const [missing, setMissing] = useState<string | null>(null);
    if (!type || missing === type) return <i className="pi pi-building" aria-hidden="true" />;
    const src = `/blocks/${type}.webp`;
    return (
        <span className={`community-block${calm ? ' is-calm' : ''}`} aria-hidden="true">
            <img src={src} alt="" width={52} height={52} onError={() => setMissing(type)} />
            <img key={count} src={src} alt="" width={52} height={52} className="community-block-paid" style={{ clipPath: `inset(${((1 - fill) * 100).toFixed(1)}% 0 0 0)` }} />
            {earned && (
                <span className="community-block-drop">
                    <img src={`/blocks/${earned}.webp`} alt="" width={52} height={52} />
                </span>
            )}
        </span>
    );
}

/**
 * D168: a quiet strip on the practice page while a shared monument is being built: how far it is, this person's share, a way to look at
 * it in the world, and a button that folds it (with a short animation) into a small one pinned in the lower left corner, which opens it
 * again. Nothing at all when no monument is being built (also after the last one).
 * The page counts the characters itself (lessonMeter), so the block fills with every key and no lesson waits for the server's figures; an
 * earned block drops onto its place between lessons only, and the first key calms it.
 * With `onLook` it is the small card of the lesson over TypeWorld (D274): the same figures in fewer words, beside the drawn keyboard; the
 * place is shown on the map under the window instead of opening the world.
 */
export function CommunityStrip({ lessonId, goalTag, onNavigate, onLook }: {
    lessonId?: string;
    goalTag?: string;
    onNavigate: (path: string) => void;
    /** `y`: at the person's own block */
    onLook?: (at: { x: number; z: number; y?: number }) => void;
}) {
    const { t } = useTranslation();
    const [folded, setFolded] = useState(hiddenNow);
    /** the strip is folding away (its animation plays before the corner button takes its place) */
    const [leaving, setLeaving] = useState(false);
    /** the strip was just opened from the corner button: only then it slides in (not on every page load) */
    const [opened, setOpened] = useState(false);
    const [now, setNow] = useState<CommunityStatus['active']>(null);
    const [strip, setStrip] = useState<HTMLElement | null>(null);
    const steady = useSteady(strip, onLook !== undefined);
    const { typed, finished } = useSyncExternalStore(lessonMeter.subscribe, lessonMeter.get);
    /** what the last lesson brought: the type of the block it paid for, or the offer of a first bench */
    const [brought, setBrought] = useState<{ earned: string | null; mark: Mark | null; offer: boolean } | null>(null);
    /** a key was pressed since the last lesson ended */
    const [calm, setCalm] = useState(true);
    const latest = useRef({ now, folded, goalTag });
    useLayoutEffect(() => {
        latest.current = { now, folded, goalTag };
    });
    const lastKey = useRef(Number.NEGATIVE_INFINITY);
    const [read] = useState(() => {
        let turn = 0;
        return () => {
            // a finished lesson is still on its way to the server: an answer could be with it or without it
            if (!lessonMeter.settled()) return;
            const mine = ++turn;
            const before = lessonMeter.get().finished;
            void fetchCommunity()
                .then(({ active }) => {
                    // another lesson ended meanwhile: the next reading has both
                    if (mine !== turn || lessonMeter.get().finished !== before) return;
                    lessonMeter.counted();
                    setNow(active);
                })
                .catch(() => {});
        };
    });
    useEffect(() => {
        const onAuth = () => {
            lessonMeter.reset();
            setBrought(null);
            read();
        };
        const onKey = () => {
            lastKey.current = performance.now();
            // the key that ended the lesson (and one typed past its end) does not send the news away
            if (lastKey.current - endedAt > OVERSHOOT_MS) setCalm(true);
        };
        let done = lessonMeter.get().finished;
        let endedAt = Number.NEGATIVE_INFINITY;
        const onMeter = () => {
            const before = done;
            done = lessonMeter.get().finished;
            const { now: was, folded: hidden, goalTag: tag } = latest.current;
            if (done <= before || !was) return;
            endedAt = performance.now();
            const after = nextBlock(was, done);
            const count = nextBlock(was, before).count;
            const earned = after.count > count ? (after.before ?? null) : null;
            const passed = latestMark(after.count, was.total);
            const mark = passed && passed.need > count ? passed : null;
            const offer = !earned && !hidden && benchDue(was, tag);
            if (offer) markBenchOffered();
            setBrought({ earned, mark, offer });
            setCalm(false);
        };
        const forget = lessonMeter.subscribe(onMeter);
        read();
        // now and then while the page is open, for everybody else's lessons; never under the hands of somebody who types
        const timer = setInterval(() => document.visibilityState === 'visible' && performance.now() - lastKey.current > TYPING_MS && read(), 120_000);
        window.addEventListener('tg:auth', onAuth);
        window.addEventListener('keydown', onKey, true);
        // a phone's keyboard may send no keydown
        window.addEventListener('beforeinput', onKey, true);
        return () => {
            forget();
            clearInterval(timer);
            window.removeEventListener('tg:auth', onAuth);
            window.removeEventListener('keydown', onKey, true);
            window.removeEventListener('beforeinput', onKey, true);
        };
    }, [read]);
    // after a lesson: only once the next one stands
    const shown = useRef(lessonId);
    useEffect(() => {
        if (shown.current === lessonId) return;
        shown.current = lessonId;
        const timer = setTimeout(read, QUIET_MS);
        return () => clearTimeout(timer);
    }, [lessonId, read]);
    // the pictures of the coming blocks are there before their turn
    const coming = now?.next.map((b) => b.type).join() ?? '';
    useEffect(() => {
        for (const type of new Set(coming.split(',').filter(Boolean))) new Image().src = `/blocks/${type}.webp`;
    }, [coming]);
    useEffect(() => {
        if (!leaving) return;
        const timer = setTimeout(() => {
            setLeaving(false);
            setFolded(true);
        }, 320);
        return () => clearTimeout(timer);
    }, [leaving]);
    if (!now) return null;
    const remember = (on: boolean) => {
        try {
            if (on) localStorage.setItem(HIDE_KEY, '1');
            else localStorage.removeItem(HIDE_KEY);
        } catch {
            /* unavailable: for this visit only */
        }
    };
    const fold = () => {
        remember(true);
        // without motion the button takes the strip's place at once
        if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) setFolded(true);
        else setLeaving(true);
    };
    const open = () => {
        remember(false);
        setOpened(true);
        setFolded(false);
    };
    const block = nextBlock(now, finished + typed);
    /** the blocks of the finished lessons; the lesson on the screen may still be left */
    const own = nextBlock(now, finished).count;
    const mark = latestMark(own, now.total);
    const markText = (m: Mark, key: 'mark' | 'reached') =>
        m.value === 1 && m.kind === 'blocks' ? t(`community.${key}First`) : t(`community.${key}${m.kind === 'blocks' ? 'Blocks' : 'Share'}`, { n: m.kind === 'blocks' ? m.value.toLocaleString(currentLocale()) : m.value });
    const earned = brought?.earned ?? null;
    /** the good news stays until the next lesson is begun; then the count goes on */
    const told = earned && calm === false;
    const left = block.left.toLocaleString(currentLocale());
    const buildBench = () => {
        if (goalTag) saveGoal(goalTag, BENCH);
        onNavigate('/world?goal=1');
    };
    if (folded)
        return (
            <button
                type="button"
                className="community-pin"
                onClick={open}
                aria-label={t('community.show')}
                title={t('community.show')}
                data-testid="community-pin"
            >
                <i className="pi pi-building" aria-hidden="true" /> {pct(now.placed, now.total)}%
            </button>
        );
    const state = `${leaving ? ' community-strip-leaving' : opened ? ' community-strip-unfold' : ''}${steady ? '' : ' community-strip-settling'}`;
    const hide = (
        <button
            type="button"
            className="community-strip-hide"
            onClick={fold}
            disabled={leaving}
            aria-label={t('community.hide')}
            title={t('community.hide')}
        >
            <i className="pi pi-chevron-down" aria-hidden="true" />
        </button>
    );
    const lookText = t(now.last ? 'community.lookMine' : 'community.look');
    if (onLook)
        return (
            <aside ref={setStrip} className={`community-strip community-card${state}`} aria-label={t('community.title')} data-testid="community-strip">
                <div className="community-card-block">
                    <BlockPicture type={block.type} count={block.count} fill={block.fill} earned={earned} calm={calm} />
                    <p key={told ? 'earned' : 'count'} className={`community-strip-news${told ? ' community-strip-earned' : ''}`}>
                        {told ? (
                            brought?.mark ? markText(brought.mark, 'reached') : t('community.blockEarned')
                        ) : (
                            <>
                                {block.type && <strong className="block-name" style={blockColor(block.color)}>{t(`worldBlocks.${block.type}`)}</strong>}
                                <span>{t('community.left', { n: left })}</span>
                            </>
                        )}
                    </p>
                </div>
                <div className="community-card-build">
                    <span className="community-card-line"><span>{t('community.strip', { n: now.ord })}</span> <b>{pct(now.placed, now.total)}%</b></span>
                    <span className="community-card-bar" aria-hidden="true"><span style={{ width: `${pct(now.placed, now.total)}%` }} /></span>
                    {own * 100_000 >= now.total && <span className="community-card-line community-card-share"><span>{t('community.share')}</span> <b>{pct(own, now.total, 3)}%</b></span>}
                </div>
                <div className="community-card-actions">
                    <button
                        type="button"
                        className="community-card-look"
                        onClick={() => onLook(now.last ? { x: now.last[0], y: now.last[1], z: now.last[2] } : { x: now.centre[0], z: now.centre[1] })}
                        title={lookText}
                    >
                        <i className="pi pi-eye" aria-hidden="true" /> <span>{lookText}</span>
                    </button>
                    {hide}
                </div>
            </aside>
        );
    return (
        <div ref={setStrip} className={`community-strip${state}`} data-testid="community-strip">
            <div className="community-strip-text">
                <BlockPicture type={block.type} count={block.count} fill={block.fill} earned={earned} calm={calm} />
                <div className="community-strip-head">
                    <strong>{t('community.strip', { n: now.ord })}</strong>
                    <div className="community-strip-figures">
                        <span className="community-strip-figure">
                            {t('community.done')} <b>{pct(now.placed, now.total)}%</b>
                        </span>
                        {own * 100_000 >= now.total && (
                            <span className="community-strip-figure">
                                {t('community.share')} <b>{pct(own, now.total, 3)}%</b>
                            </span>
                        )}
                        {mark && (
                            <span key={`${mark.kind}${mark.value}`} className="community-strip-figure community-strip-mark">
                                <i className="pi pi-star-fill" aria-hidden="true" /> {markText(mark, 'mark')}
                            </span>
                        )}
                    </div>
                </div>
                {brought?.offer ? (
                    <small className="community-strip-hint">
                        {t('community.offer')}{' '}
                        <button type="button" className="community-strip-offer" onClick={buildBench}>
                            {t('community.offerBuild')}
                        </button>
                    </small>
                ) : (
                    <small key={told ? 'earned' : 'count'} className={`community-strip-hint community-strip-news${told ? ' community-strip-earned' : ''}`}>
                        {told ? (
                            brought?.mark ? markText(brought.mark, 'reached') : t('community.blockEarned')
                        ) : block.type ? (
                            <Trans
                                t={t}
                                i18nKey="community.nextNamed"
                                values={{ name: t(`worldBlocks.${block.type}`), n: left }}
                                components={{ name: <strong className="block-name" style={blockColor(block.color)} />, n: <b /> }}
                            />
                        ) : (
                            t('community.nextBlock', { n: left })
                        )}
                    </small>
                )}
            </div>
            <div className="community-strip-actions">
                <button
                    type="button"
                    className="btn btn-sm community-strip-look"
                    onClick={() =>
                        onNavigate(now.last ? `/world?x=${now.last[0]}&z=${now.last[2]}&y=${now.last[1]}` : `/world?x=${now.centre[0]}&z=${now.centre[1]}`)
                    }
                >
                    <i className="pi pi-eye" aria-hidden="true" /> {lookText}
                </button>
                {hide}
            </div>
        </div>
    );
}
