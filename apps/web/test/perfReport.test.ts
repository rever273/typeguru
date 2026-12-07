import { describe, expect, it } from 'vitest';
import { WorldPerfReportSchema } from '@typeguru/contracts';
import { buildReport, percentile, RequestLog, routeOf } from '../src/world/perfReport';

const entry = (name: string, extra: Partial<PerformanceResourceTiming> = {}) =>
    ({ name, duration: 812.34, transferSize: 900, decodedBodySize: 900, responseEnd: 1000, serverTiming: [{ name: 'app', duration: 300, description: '' }, { name: 'db', duration: 280.06, description: '2 batches' }], ...extra }) as unknown as PerformanceResourceTiming;

describe('D157: lag report', () => {
    it('names world routes only', () => {
        expect(routeOf('https://typeguru.org/api/v1/world/tile/1/2/1.5.9')).toBe('tile');
        expect(routeOf('https://typeguru.org/api/v1/world/tiles?tiles=0:0')).toBe('tiles');
        expect(routeOf('https://typeguru.org/api/v1/world/admin/users?q=a')).toBeNull();
        expect(routeOf('https://typeguru.org/api/v1/me')).toBeNull();
    });

    it('takes percentiles of unsorted lists', () => {
        expect(percentile([], 0.5)).toBe(0);
        expect(percentile([30, 10, 20, 40], 0.5)).toBe(30);
        expect(percentile([30, 10, 20, 40], 1)).toBe(40);
    });

    it('keeps the newest 24 world requests with their server timings', () => {
        const log = new RequestLog();
        log.add(entry('https://x/api/v1/me'));
        for (let i = 0; i < 30; i++) log.add(entry(`https://x/api/v1/world/changes?since=${i}`, { responseEnd: i }));
        log.add(entry('https://x/api/v1/world/tile/0/0/1.2.3', { transferSize: 0 }));
        const list = log.requests(2000);
        expect(list).toHaveLength(24);
        expect(list[23]).toEqual({ route: 'tile', ms: 812.3, app: 300, db: 280.1, cached: true, ago: 1000 });
        expect(list[0]!.route).toBe('changes');
        // a hung request stays within the server's range, so the report is still valid
        log.add(entry('https://x/api/v1/world/build', { duration: 9_000_000 }));
        expect(log.requests(2000)[23]!.ms).toBe(600_000);
    });

    it('builds a report the server accepts, with non-ASCII text replaced', () => {
        const nav = { userAgent: 'Mozilla/5.0 Тест', hardwareConcurrency: 4, deviceMemory: 2, connection: { effectiveType: '3g', rtt: 450 } } as unknown as Navigator;
        const win = { devicePixelRatio: 2, innerWidth: 390, innerHeight: 800 } as unknown as Window;
        const report = buildReport(
            {
                openedAt: 0,
                now: 65_400,
                perf: { gaps: [16, 17, 120, 18], renders: [2, 3], rebuilds: 4, rebuildMax: 25.55, slowSteps: 1 },
                lastRebuildMs: 3.94,
                render: { calls: 50, triangles: 9000 },
                meshes: 20,
                blocks: 12000,
                drawn: 3000,
                quality: 'simple',
                shadows: false,
                pixelRatio: 1,
                gpu: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device))',
                software: true,
                chunks: 30,
                chunkRequests: 2,
                requests: [],
            },
            nav,
            win,
        );
        expect(WorldPerfReportSchema.parse(report)).toEqual(report);
        expect(report).toMatchObject({ seconds: 65, frameP50: 18, frameMax: 120, rebuildMax: 25.6, cores: 4, memoryGb: 2, netType: '3g', netRtt: 450, width: 390, ua: 'Mozilla/5.0 ????' });
    });
});
