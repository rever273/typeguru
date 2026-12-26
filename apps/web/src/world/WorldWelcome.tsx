import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

const seenKey = 'tg_world_welcome_seen';
const preview = import.meta.env.DEV ? new URLSearchParams(location.search).get('goalPreview') : null;
export const previewEarn = preview === 'welcome-earn';
export const previewWelcome = preview === 'welcome-guest' || preview === 'welcome-account' || preview === 'welcome-idle' || previewEarn;
const PreviewPanel = import.meta.env.DEV ? lazy(() => import('./GoalPreviewPanel')) : null;

function wasSeen() {
    try { return localStorage.getItem(seenKey) === '1'; } catch { return false; }
}

/**
 * The invitation over the map. `earn` (D265): somebody without points is told once where they come from and is not offered a home yet; that one does
 * not come back after a while, and closing it does not close the later invitation to build a home.
 */
export function WorldWelcome({ signedIn, earn, onEarnClosed, onPractice, onChoose, onDismiss }: {
    signedIn: boolean;
    earn: boolean;
    /** the word about points is not on the screen (any more): what waited for it may show */
    onEarnClosed: (closed: true) => void;
    onPractice: () => void;
    onChoose: () => void;
    onDismiss: () => void;
}) {
    const { t } = useTranslation();
    const anchor = useRef<HTMLDivElement>(null);
    const [view, setView] = useState<'large' | 'idle' | 'hidden'>(() =>
        previewWelcome ? (preview === 'welcome-idle' ? 'idle' : 'large') : document.hidden || wasSeen() ? 'hidden' : 'large');
    const account = previewWelcome ? preview === 'welcome-account' : signedIn;
    const message = t(earn ? 'world.invite.earnText' : account ? 'world.invite.text' : 'world.invite.guestText');
    const copy = useRef<HTMLParagraphElement>(null);

    useEffect(() => {
        if (earn && view === 'hidden') onEarnClosed(true);
    }, [earn, view, onEarnClosed]);

    useLayoutEffect(() => {
        const node = copy.current;
        if (!node) return;
        let width = 0;
        const fit = () => {
            width = node.clientWidth;
            node.style.removeProperty('font-size');
            if (!width) return;
            const style = getComputedStyle(node);
            const fits = () => node.scrollHeight <= Math.ceil(2 * parseFloat(style.lineHeight));
            if (fits()) return;
            // Find the largest fitting quarter-pixel size without clipping the translation.
            let low = 1, high = Math.ceil(parseFloat(style.fontSize) * 4);
            while (high - low > 1) {
                const mid = Math.floor((low + high) / 2);
                node.style.fontSize = mid / 4 + 'px';
                if (fits()) low = mid;
                else high = mid;
            }
            node.style.fontSize = low / 4 + 'px';
        };
        fit();
        const observer = new ResizeObserver(() => {
            if (width !== node.clientWidth) fit();
        });
        observer.observe(node);
        document.fonts.addEventListener('loadingdone', fit);
        return () => {
            observer.disconnect();
            document.fonts.removeEventListener('loadingdone', fit);
        };
    }, [message, view]);

    useEffect(() => {
        const stage = anchor.current?.closest<HTMLElement>('.world-stage');
        let timer: number | undefined;
        const wait = (event?: Event) => {
            if (event?.target instanceof Element && event.target.closest('.world-welcome, [data-goal-preview]')) return;
            window.clearTimeout(timer);
            setView('hidden');
            if (!document.hidden && !earn) timer = window.setTimeout(() => setView('idle'), 8000);
        };
        if (!previewWelcome) {
            const frame = window.requestAnimationFrame(() => {
                if (document.hidden) return;
                try { localStorage.setItem(seenKey, '1'); } catch { /* optional hint */ }
            });
            stage?.addEventListener('pointerdown', wait);
            stage?.addEventListener('wheel', wait, { passive: true });
            stage?.addEventListener('keydown', wait);
            document.addEventListener('visibilitychange', wait);
            if (view === 'hidden') wait();
            return () => {
                window.cancelAnimationFrame(frame);
                window.clearTimeout(timer);
                stage?.removeEventListener('pointerdown', wait);
                stage?.removeEventListener('wheel', wait);
                stage?.removeEventListener('keydown', wait);
                document.removeEventListener('visibilitychange', wait);
            };
        }
    }, []);

    return <>
        <div ref={anchor} hidden />
        {previewWelcome && PreviewPanel && <Suspense fallback={null}>
            <PreviewPanel reset={() => setView(preview === 'welcome-idle' ? 'idle' : 'large')} idle={() => setView('idle')} />
        </Suspense>}
        {view !== 'hidden' && (
            <section className={'world-welcome world-welcome--' + view + (earn ? ' world-welcome--middle' : '')} data-testid="world-welcome"
                aria-label={t(earn ? 'world.invite.earnLabel' : 'world.invite.label')}>
                <p ref={copy}>{message}</p>
                <div className="world-welcome-actions">
                    <button type="button" className="btn btn-primary" onClick={previewWelcome ? () => setView('hidden') : earn ? onPractice : onChoose}>
                        <i aria-hidden="true" className={earn ? 'pi pi-keyboard' : 'pi pi-home'} /> {t(earn ? 'world.invite.earnStart' : account ? 'world.invite.choose' : 'world.invite.guestChoose')}
                    </button>
                    <button type="button" className="btn" onClick={previewWelcome || earn ? () => setView('hidden') : onDismiss}>
                        {t(earn ? 'world.invite.earnLook' : 'world.invite.explore')}
                    </button>
                </div>
            </section>
        )}
    </>;
}
