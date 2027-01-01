import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { WorldRecap as Recap } from '@typeguru/contracts';
import { chunkOf } from '@typeguru/core';
import { fetchMe, fetchWorldRecap } from '../api';
import type { WorldEngine } from './engine';
import { readVisit, recapDue, saveVisit } from './recapVisit';

type Stop = Recap['stops'][number];
/** how long a stop stays after its pulses before the tour moves on by itself (animated only) */
const NEXT_MS = 1500;
const KEEP_MS = 60_000;

/**
 * TG_013 stage 8: "While you were away". After more than a day away (this browser's own last visit, per viewer), a small "See what changed /
 * Skip" prompt offers a tour of up to five places where other people built; each stop loads its chunks, then the surviving changed blocks
 * pulse gold two or three times and the tour moves on (reduced motion: a still outline and manual steps). Camera input, a hidden tab, Escape,
 * leaving or Exit stop it, and every mark is cleared. The prompt never interrupts a shared link, an active placement or a first-run prompt:
 * it waits for them.
 */
export function WorldRecap({
    engine,
    ready,
    revision,
    busy,
    onVisible,
    ensure,
    host,
}: {
    engine: () => WorldEngine | null;
    /** the world state is loaded and the first view is drawn */
    ready: boolean;
    /** the newest revision the page has seen */
    revision: () => number;
    /** a shared link, a placement or another first-run prompt is in the way */
    busy: boolean;
    onVisible: (shown: boolean) => void;
    ensure: (keys: Array<[number, number]>) => Promise<unknown>;
    host: HTMLElement | null;
}) {
    const { t } = useTranslation();
    const [stops, setStops] = useState<Stop[] | null>(null);
    const [sampled, setSampled] = useState(false);
    const [phase, setPhase] = useState<'prompt' | 'tour' | 'done'>('prompt');
    const [index, setIndex] = useState(0);
    const [loadingStop, setLoadingStop] = useState(false);
    const run = useRef(0);
    const started = useRef(false);
    /** marks this visit as seen and keeps it up to date; called once the recap is settled (nothing to show, or See / Skip chosen) */
    const settle = useRef<() => void>(() => {});

    // once per page: freeze the previous visit, ask for the recap if it is due, then keep this visit up to date while the page is visible
    useEffect(() => {
        if (!ready || started.current) return;
        started.current = true;
        let alive = true;
        let keep: ReturnType<typeof setInterval> | null = null;
        void (async () => {
            const viewer = await fetchMe().then((m) => m.ownerTag ?? 'none').catch(() => null);
            if (!alive || viewer === null) return;
            const prev = readVisit(viewer);
            const visit = () => saveVisit(viewer, { at: Date.now(), rev: revision() });
            settle.current = () => {
                settle.current = () => {};
                if (!alive) return;
                visit();
                keep = setInterval(() => {
                    if (document.visibilityState === 'visible') visit();
                }, KEEP_MS);
            };
            if (recapDue(prev, Date.now(), revision())) {
                const r = await fetchWorldRecap(prev!.rev).catch(() => null);
                if (!alive) return;
                // a failed read keeps the old visit: unknown is not "nothing changed"
                if (!r) return;
                // with places to show, the visit counts as seen only once the person answers the prompt (a prompt never shown comes back next time)
                if (r.stops.length) {
                    setSampled(r.sampled);
                    setStops(r.stops);
                } else settle.current();
            } else settle.current();
        })();
        return () => {
            alive = false;
            if (keep) clearInterval(keep);
        };
    }, [ready]);

    const stop = () => {
        run.current++;
        engine()?.clearRecapMarks();
        setLoadingStop(false);
        setPhase('done');
    };

    const go = async (i: number) => {
        const e = engine();
        if (!e || !stops) return;
        const mine = ++run.current;
        setIndex(i);
        e.clearRecapMarks();
        const s = stops[i]!;
        e.setView({ x: s.x, z: s.z });
        setLoadingStop(true);
        const chunks = new Map<string, [number, number]>();
        for (const [x, , z] of s.cells) {
            const cx = chunkOf(x), cz = chunkOf(z);
            chunks.set(`${cx}:${cz}`, [cx, cz]);
        }
        await ensure([...chunks.values()]).catch(() => {});
        if (run.current !== mine) return;
        setLoadingStop(false);
        await e.showRecapMarks(s.cells);
        if (run.current !== mine || e.prefersReducedMotion || i >= stops.length - 1) return;
        setTimeout(() => {
            if (run.current === mine) void go(i + 1);
        }, NEXT_MS);
    };

    // camera input, a hidden tab and Escape stop the tour; leaving the page clears the marks
    useEffect(() => {
        if (phase !== 'tour') return;
        const input = (ev: Event) => {
            if (host && ev.target instanceof Node && host.contains(ev.target)) stop();
        };
        const hidden = () => document.visibilityState === 'hidden' && stop();
        const key = (ev: KeyboardEvent) => ev.key === 'Escape' && stop();
        window.addEventListener('pointerdown', input, true);
        window.addEventListener('wheel', input, { capture: true, passive: true });
        document.addEventListener('visibilitychange', hidden);
        window.addEventListener('keydown', key);
        return () => {
            window.removeEventListener('pointerdown', input, true);
            window.removeEventListener('wheel', input, true);
            document.removeEventListener('visibilitychange', hidden);
            window.removeEventListener('keydown', key);
        };
    }, [phase, host]);
    useEffect(
        () => () => {
            run.current++;
            engine()?.clearRecapMarks();
        },
        [],
    );

    const visible = Boolean(stops && phase !== 'done' && (phase !== 'prompt' || !busy));
    useEffect(() => {
        onVisible(visible);
        return () => onVisible(false);
    }, [visible, onVisible]);
    if (!stops || phase === 'done') return null;
    if (phase === 'prompt') {
        if (busy) return null;
        return (
            <div className="world-warn world-first world-recap" role="dialog" aria-label={t('world.recap.title')}>
                <strong><i className="pi pi-history" aria-hidden="true" /> {t('world.recap.title')}</strong>
                <p>{t('world.recap.prompt', { count: stops.length })}</p>
                <div className="world-recap-actions">
                    <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={() => {
                            settle.current();
                            setPhase('tour');
                            void go(0);
                        }}
                    >
                        <i className="pi pi-eye" aria-hidden="true" /> {t('world.recap.see')}
                    </button>
                    <button type="button" className="btn btn-sm" onClick={() => {
                            settle.current();
                            setPhase('done');
                        }}>
                        <i className="pi pi-times" aria-hidden="true" /> {t('world.recap.skip')}
                    </button>
                </div>
            </div>
        );
    }
    const s = stops[index]!;
    const manual = engine()?.prefersReducedMotion ?? false;
    return (
        <div className="world-recap-tour" role="region" aria-label={t('world.recap.title')} aria-live="polite">
            <strong>{t('world.recap.stop', { n: index + 1, total: stops.length })}</strong>
            <span>
                {s.home && <em>{t('world.recap.home')} · </em>}
                {s.land > 0 && t('world.recap.land', { count: s.land })}
                {s.land > 0 && s.builds > 0 && ' · '}
                {s.builds > 0 && t('world.recap.builds', { count: s.builds })}
                {loadingStop && ` · ${t('world.recap.loading')}`}
            </span>
            {sampled && <small>{t('world.recap.sampled')}</small>}
            <div>
                <button type="button" className="btn btn-sm" disabled={index === 0} onClick={() => void go(index - 1)}>
                    <i className="pi pi-chevron-left" aria-hidden="true" /> {t('world.recap.prev')}
                </button>
                <button type="button" className="btn btn-sm" disabled={index >= stops.length - 1} onClick={() => void go(index + 1)}>
                    {t('world.recap.next')} <i className="pi pi-chevron-right" aria-hidden="true" />
                </button>
                <button type="button" className="btn btn-sm" onClick={stop}>
                    <i className="pi pi-times" aria-hidden="true" /> {t('world.recap.exit')}
                </button>
            </div>
            {manual && <small>{t('world.recap.manual')}</small>}
        </div>
    );
}
