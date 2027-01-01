import { capital } from '../components/letterCase';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TYPING_PROFILES, type WorldLetters } from '@typeguru/contracts';
import { LETTER_ALPHABETS, type LetterLang } from '@typeguru/core';
import { fetchWorldLetters } from '../api';
import { typingLanguageOf } from '../typingLanguageDefault';
import { AlbumBook } from './albumBook';
import { currentLocale } from '../i18n';

/** Tab and Shift+Tab go round the buttons of `box` instead of walking on to the page behind it */
export function keepTabInside(e: Pick<KeyboardEvent, 'shiftKey' | 'preventDefault'>, box: Pick<HTMLElement, 'querySelectorAll'> | null, active: Element | null): void {
    const stops = [...(box?.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? [])];
    if (!stops.length) return;
    const at = stops.indexOf(active as HTMLElement);
    const next = e.shiftKey ? (at <= 0 ? stops.length - 1 : at - 1) : (at + 1) % stops.length;
    e.preventDefault();
    stops[next]!.focus();
}

/**
 * TG_014: the letter album. A voxel book with one spread per typing language; the pages a person never practised are not offered, so with
 * one language there is nothing to turn. It opens at the most practised language. A guest, or an account without a finished home, sees an
 * empty album and how to start collecting.
 */
export function LetterAlbum({ onClose, onBuildHome, onRare }: { onClose: () => void; onBuildHome: () => void; onRare: () => void }) {
    const { t, i18n } = useTranslation();
    const holderRef = useRef<HTMLDivElement | null>(null);
    const bookRef = useRef<AlbumBook | null>(null);
    const [album, setAlbum] = useState<WorldLetters | null>(null);
    const [failed, setFailed] = useState(false);
    const [index, setIndex] = useState(0);
    const still = useMemo(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false, []);

    useEffect(() => {
        let stale = false;
        fetchWorldLetters()
            .then((a) => !stale && setAlbum(a))
            .catch(() => !stale && setFailed(true));
        return () => {
            stale = true;
        };
    }, []);

    // the pages offered: every practised language (in a fixed order); none practised yet, the interface language's page
    const pages = useMemo<LetterLang[]>(() => {
        const practised = (album?.pages ?? []).filter((p) => p.practised > 0).map((p) => p.lang);
        if (practised.length) return practised;
        return [typingLanguageOf(i18n.language) ?? 'en'];
    }, [album, i18n.language]);
    const startAt = useMemo(() => {
        const list = album?.pages ?? [];
        let best = 0;
        pages.forEach((lang, i) => {
            if ((list.find((p) => p.lang === lang)?.practised ?? 0) > (list.find((p) => p.lang === pages[best])?.practised ?? 0)) best = i;
        });
        return best;
    }, [album, pages]);
    const lang = pages[Math.min(index, pages.length - 1)]!;
    const pageOf = (l: LetterLang) => ({ alphabet: LETTER_ALPHABETS[l], counts: album?.pages.find((p) => p.lang === l)?.letters ?? {} });

    // the book: made once the album has arrived, opened at the most practised language
    useEffect(() => {
        const holder = holderRef.current;
        if (!holder || !album) return;
        // a fresh canvas for every book: a WebGL context is never reused after its renderer was disposed
        const canvas = document.createElement('canvas');
        holder.appendChild(canvas);
        let book: AlbumBook;
        try {
            book = new AlbumBook(canvas, still);
        } catch {
            canvas.remove();
            setFailed(true);
            return;
        }
        bookRef.current = book;
        setIndex(startAt);
        book.open(pageOf(pages[startAt]!));
        const onResize = () => book.resize();
        const observer = new ResizeObserver(onResize);
        observer.observe(canvas);
        return () => {
            observer.disconnect();
            book.dispose();
            canvas.remove();
            bookRef.current = null;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [album]);

    const go = (dir: 1 | -1) => {
        const next = index + dir;
        if (next < 0 || next >= pages.length) return;
        setIndex(next);
        bookRef.current?.turn(pageOf(pages[next]!), dir);
    };
    const goRef = useRef(go);
    goRef.current = go;
    const box = useRef<HTMLDivElement>(null);
    // a modal window: the focus goes in, stays in (Tab below) and returns to where it was
    useEffect(() => {
        const before = document.activeElement as HTMLElement | null;
        box.current?.focus({ preventScroll: true });
        return () => before?.focus({ preventScroll: true });
    }, []);
    useEffect(() => {
        // a modal book: the world's own keys (build, destroy, rotate, the camera) wait while it is open
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Tab') {
                keepTabInside(e, box.current, document.activeElement);
                return;
            }
            e.stopPropagation();
            if (e.key === 'Escape') onClose();
            else if (e.key === 'ArrowRight') goRef.current(1);
            else if (e.key === 'ArrowLeft') goRef.current(-1);
            else return;
            e.preventDefault();
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [onClose]);

    const counts = album?.pages.find((p) => p.lang === lang)?.letters ?? {};
    const pageTotal = Object.values(counts).reduce((a, b) => a + b, 0);
    const kinds = LETTER_ALPHABETS[lang].filter((ch) => (counts[ch] ?? 0) > 0).length;
    const swipe = useRef<number | null>(null);

    return (
        <div ref={box} tabIndex={-1} className="world-album" role="dialog" aria-modal="true" aria-label={t('world.album.title')} onClick={(e) => e.target === e.currentTarget && onClose()}>
            <div className="world-album-head">
                <span className="world-album-title">{t('world.album.title')}</span>
                <span className="world-album-lang">{TYPING_PROFILES[lang].name}</span>
                {pages.length > 1 && (
                    <span className="world-album-dots" aria-hidden="true">
                        {pages.map((p, i) => (
                            <span key={p} className={i === index ? 'on' : ''} />
                        ))}
                    </span>
                )}
            </div>
            <button type="button" className="btn world-album-close" onClick={onClose} aria-label={t('world.close')}>
                <i className="pi pi-times" aria-hidden="true" />
            </button>
            <div
                ref={holderRef}
                className="world-album-canvas"
                aria-hidden="true"
                onPointerDown={(e) => (swipe.current = e.clientX)}
                onPointerUp={(e) => {
                    if (swipe.current === null) return;
                    const dx = e.clientX - swipe.current;
                    swipe.current = null;
                    if (Math.abs(dx) > 60) go(dx < 0 ? 1 : -1);
                }}
            />
            {pages.length > 1 && (
                <>
                    <button type="button" className="btn world-album-turn prev" onClick={() => go(-1)} disabled={index === 0} aria-label={t('world.album.prev')}>
                        <i className="pi pi-chevron-left" aria-hidden="true" />
                    </button>
                    <button type="button" className="btn world-album-turn next" onClick={() => go(1)} disabled={index === pages.length - 1} aria-label={t('world.album.next')}>
                        <i className="pi pi-chevron-right" aria-hidden="true" />
                    </button>
                </>
            )}
            <div className="world-album-foot">
                {failed ? (
                    <p>{t('world.errors.NETWORK')}</p>
                ) : !album ? (
                    <p className="muted">{t('world.plaque.loading')}</p>
                ) : album.home !== 'completed' ? (
                    <div className="world-album-nohome">
                        <p>{t('world.album.noHome')}</p>
                        <button type="button" className="btn btn-primary" onClick={onBuildHome}>
                            <i className="pi pi-home" aria-hidden="true" /> {t('world.album.buildHome')}
                        </button>
                    </div>
                ) : (
                    <>
                        <p className="world-album-total">
                            {t('world.album.collected', { n: album.total.toLocaleString(currentLocale()) })}
                            <span className="muted"> · {t('world.album.kinds', { n: kinds, of: LETTER_ALPHABETS[lang].length, page: pageTotal.toLocaleString(currentLocale()) })}</span>
                        </p>
                        <p className="world-album-hint">{album.waiting.length ? t('world.album.waiting', { n: album.waiting.length }) : t('world.album.hint')}</p>
                        {/* D191: letters buy rare pieces, one placement at a time */}
                        <button type="button" className="btn world-album-rare" onClick={onRare}>
                            <i className="pi pi-star" aria-hidden="true" /> {t('world.album.rare')}
                        </button>
                    </>
                )}
            </div>
            <ul className="visually-hidden">
                {LETTER_ALPHABETS[lang].map((ch) => (
                    <li key={ch}>{t('world.album.letter', { letter: capital(ch), n: counts[ch] ?? 0 })}</li>
                ))}
            </ul>
        </div>
    );
}
