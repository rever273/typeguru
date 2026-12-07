import { WORLD_PERF_ROUTES, type WorldPerfReport, type WorldPerfRequest } from '@typeguru/contracts';

/**
 * D157: the lag report of TypeWorld. Nothing leaves the browser until the person presses "Lag report"; then this module turns the
 * measurements the page keeps anyway (frame times, map rebuilds, the timings of recent world requests) into one report.
 */

type Route = (typeof WORLD_PERF_ROUTES)[number];

/** the world route of an API path, or null for any other request */
export function routeOf(url: string): Route | null {
    const m = /\/api\/v1\/world\/([a-z]+)/.exec(url);
    const name = m?.[1];
    return name && (WORLD_PERF_ROUTES as readonly string[]).includes(name) ? (name as Route) : null;
}

/** the value at a fraction of the sorted list (0 for an empty one), rounded to 0.1 ms */
export function percentile(list: readonly number[], p: number): number {
    if (!list.length) return 0;
    const sorted = [...list].sort((a, b) => a - b);
    return round(sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]!);
}

// within the server's range (0 to 10 minutes), so one hung request or a suspended tab never makes the whole report invalid
const round = (v: number): number => Math.round(Math.min(600_000, Math.max(0, v)) * 10) / 10;
const ascii = (text: string, max: number): string => text.replace(/[^\x20-\x7e]/g, '?').slice(0, max);

/** the latest world requests of this page, newest last (a ring of 24, filled by a PerformanceObserver) */
export class RequestLog {
    private list: Array<{ entry: PerformanceResourceTiming; route: Route }> = [];
    private observer: PerformanceObserver | null = null;

    start(): void {
        if (typeof PerformanceObserver === 'undefined') return;
        this.observer = new PerformanceObserver((entries) => {
            for (const e of entries.getEntries() as PerformanceResourceTiming[]) this.add(e);
        });
        try {
            this.observer.observe({ type: 'resource', buffered: true });
        } catch {
            this.observer = null;
        }
    }

    add(entry: PerformanceResourceTiming): void {
        const route = routeOf(entry.name);
        if (!route) return;
        this.list.push({ entry, route });
        if (this.list.length > 24) this.list.splice(0, this.list.length - 24);
    }

    stop(): void {
        this.observer?.disconnect();
        this.observer = null;
    }

    requests(now: number): WorldPerfRequest[] {
        return this.list.map(({ entry, route }) => {
            const timing = (name: string) => entry.serverTiming?.find((t) => t.name === name)?.duration;
            const app = timing('app');
            const db = timing('db');
            return {
                route,
                ms: round(entry.duration),
                ...(app !== undefined ? { app: round(app) } : {}),
                ...(db !== undefined ? { db: round(db) } : {}),
                // a response from the browser's own cache transfers nothing (a cross-check, not exact for every browser)
                cached: entry.transferSize === 0 && entry.decodedBodySize > 0,
                ago: round(Math.min(600_000, now - entry.responseEnd)),
            };
        });
    }
}

/** what the page knows when the person presses the button */
export interface ReportInput {
    openedAt: number;
    now: number;
    perf: { gaps: readonly number[]; renders: readonly number[]; rebuilds: number; rebuildMax: number; slowSteps: number };
    lastRebuildMs: number;
    render: { calls: number; triangles: number };
    meshes: number;
    blocks: number;
    drawn: number;
    quality: 'beautiful' | 'simple';
    shadows: boolean;
    pixelRatio: number;
    gpu: string;
    software: boolean;
    chunks: number;
    chunkRequests: number;
    requests: WorldPerfRequest[];
}

/** the report of the input and the browser's own figures (screen, cores, memory, network, user agent) */
export function buildReport(i: ReportInput, nav: Navigator = navigator, win: Window = window): WorldPerfReport {
    const extra = nav as Navigator & { deviceMemory?: number; connection?: { effectiveType?: string; rtt?: number } };
    const count = (v: number) => Math.max(0, Math.min(1_000_000_000, Math.round(v)));
    return {
        v: 1,
        seconds: count((i.now - i.openedAt) / 1000),
        frameP50: percentile(i.perf.gaps, 0.5),
        frameP90: percentile(i.perf.gaps, 0.9),
        frameMax: percentile(i.perf.gaps, 1),
        movingFrames: i.perf.gaps.length,
        renderP50: percentile(i.perf.renders, 0.5),
        renderP90: percentile(i.perf.renders, 0.9),
        rebuilds: count(i.perf.rebuilds),
        rebuildLast: round(i.lastRebuildMs),
        rebuildMax: round(i.perf.rebuildMax),
        slowSteps: count(i.perf.slowSteps),
        drawCalls: count(i.render.calls),
        triangles: count(i.render.triangles),
        meshes: count(i.meshes),
        blocks: count(i.blocks),
        drawn: count(i.drawn),
        quality: i.quality,
        shadows: i.shadows,
        pixelRatio: Math.min(16, i.pixelRatio),
        devicePixelRatio: Math.min(16, win.devicePixelRatio || 1),
        width: count(win.innerWidth),
        height: count(win.innerHeight),
        gpu: ascii(i.gpu, 160),
        software: i.software,
        ...(nav.hardwareConcurrency ? { cores: count(nav.hardwareConcurrency) } : {}),
        ...(typeof extra.deviceMemory === 'number' ? { memoryGb: Math.min(4096, extra.deviceMemory) } : {}),
        ...(extra.connection?.effectiveType ? { netType: ascii(extra.connection.effectiveType, 16) } : {}),
        ...(typeof extra.connection?.rtt === 'number' ? { netRtt: Math.min(600_000, Math.max(0, extra.connection.rtt)) } : {}),
        chunks: count(i.chunks),
        chunkRequests: count(i.chunkRequests),
        requests: i.requests.slice(-24),
        ua: ascii(nav.userAgent, 240),
    };
}
