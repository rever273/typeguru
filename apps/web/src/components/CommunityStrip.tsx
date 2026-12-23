import { useEffect, useLayoutEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { CommunityStatus } from '@typeguru/contracts';
import { fetchCommunity } from '../api';
import { currentLocale } from '../i18n';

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
 */
function useSteady(el: HTMLElement | null): boolean {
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
            const top = el.getBoundingClientRect().top + window.scrollY;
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
    }, [el]);
    return steady;
}

/** a share of the monument in percent; one lesson is a few thousandths of one, so a person's share shows three decimals */
const pct = (part: number, total: number, digits = 2): string => ((Math.min(part, total) / Math.max(1, total)) * 100).toFixed(digits);

/**
 * D168: a quiet strip on the practice page while a shared monument is being built: how far it is, this person's share, a way to look at
 * it in the world, and a button that folds it (with a short animation) into a small one pinned in the lower left corner, which opens it
 * again. Nothing at all when no monument is being built.
 */
export function CommunityStrip({ onNavigate }: { onNavigate: (path: string) => void }) {
    const { t } = useTranslation();
    const [folded, setFolded] = useState(hiddenNow);
    /** the strip is folding away (its animation plays before the corner button takes its place) */
    const [leaving, setLeaving] = useState(false);
    /** the strip was just opened from the corner button: only then it slides in (not on every page load) */
    const [opened, setOpened] = useState(false);
    const [now, setNow] = useState<CommunityStatus['active']>(null);
    const [strip, setStrip] = useState<HTMLDivElement | null>(null);
    const steady = useSteady(strip);
    useEffect(() => {
        let off = false;
        let later: ReturnType<typeof setTimeout> | null = null;
        const read = () =>
            void fetchCommunity()
                .then((r) => !off && setNow(r.active))
                .catch(() => {});
        // a finished lesson's blocks are placed by the server's run once a minute: read again a little after it, when they stand
        const afterLesson = () => {
            read();
            if (later) clearTimeout(later);
            later = setTimeout(read, 75_000);
        };
        read();
        // and now and then while the page is open, for everybody else's lessons
        const timer = setInterval(() => document.visibilityState === 'visible' && read(), 120_000);
        window.addEventListener('tg:xp', afterLesson);
        return () => {
            off = true;
            if (later) clearTimeout(later);
            clearInterval(timer);
            window.removeEventListener('tg:xp', afterLesson);
        };
    }, []);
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
    return (
        <div
            ref={setStrip}
            className={`community-strip${leaving ? ' community-strip-leaving' : opened ? ' community-strip-unfold' : ''}${steady ? '' : ' community-strip-settling'}`}
            data-testid="community-strip"
        >
            <div className="community-strip-text">
                <i className="pi pi-building" aria-hidden="true" />
                <div>
                    {t('community.strip', { percent: pct(now.placed, now.total), n: now.ord })}
                    {now.mine * 100_000 >= now.total && (
                        <span className="community-strip-share">{t('community.share', { share: pct(now.mine, now.total, 3) })}</span>
                    )}
                </div>
                <small className="community-strip-hint">
                    {now.charsToNext > 0 ? t('community.nextBlock', { n: now.charsToNext.toLocaleString(currentLocale()) }) : t('community.blockQueued')}
                </small>
            </div>
            <div className="community-strip-actions">
                <button
                    type="button"
                    className="btn btn-sm community-strip-look"
                    onClick={() =>
                        onNavigate(now.last ? `/world?x=${now.last[0]}&z=${now.last[2]}&y=${now.last[1]}` : `/world?x=${now.centre[0]}&z=${now.centre[1]}`)
                    }
                >
                    <i className="pi pi-eye" aria-hidden="true" /> {t('community.look')}
                </button>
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
            </div>
        </div>
    );
}
