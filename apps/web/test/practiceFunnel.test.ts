import { beforeEach, describe, expect, it, vi } from 'vitest';

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal('window', { location: { hostname: 'typeguru.org', href: 'https://typeguru.org/' }, addEventListener: vi.fn(), requestIdleCallback: (run: () => void) => run() });
  vi.stubGlobal('document', { referrer: '', head: { appendChild: vi.fn() }, createElement: () => ({}) });
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('localStorage', { getItem: () => null });
});

describe('anonymous practice milestones', () => {
  it('sends only the event name to the existing Google tag', async () => {
    const { loadAnalytics, trackPracticeFunnel } = await import('../src/analytics');
    loadAnalytics();
    trackPracticeFunnel('practice_halfway');
    const sent = window.dataLayer!.filter((entry) => Object.prototype.toString.call(entry) === '[object Arguments]').map((entry) => Array.from(entry as IArguments));
    expect(sent).toContainEqual(['event', 'practice_halfway', { send_to: 'G-KWJGEJGT2M' }]);
  });
  it('fetches the counters only after the page has loaded, keeping what was recorded meanwhile', async () => {
    const { loadAnalytics, trackPracticeFunnel } = await import('../src/analytics');
    loadAnalytics();
    trackPracticeFunnel('practice_shown');
    expect(document.head.appendChild).not.toHaveBeenCalled();
    const onLoad = vi.mocked(window.addEventListener).mock.calls.filter(([type]) => type === 'load').map(([, handler]) => handler as () => void);
    expect(onLoad).toHaveLength(2);
    onLoad.forEach((handler) => handler());
    expect(document.head.appendChild).toHaveBeenCalledTimes(2);
    expect(window.dataLayer!.length).toBeGreaterThan(0);
  });
  it('does not send when analytics is refused or Global Privacy Control is enabled', async () => {
    vi.stubGlobal('localStorage', { getItem: () => 'denied' });
    const { loadAnalytics, trackPracticeFunnel } = await import('../src/analytics');
    loadAnalytics();
    trackPracticeFunnel('practice_shown');
    expect(window.dataLayer).toBeUndefined();
    vi.stubGlobal('localStorage', { getItem: () => null });
    vi.stubGlobal('navigator', { globalPrivacyControl: true });
    loadAnalytics();
    trackPracticeFunnel('practice_shown');
    expect(window.dataLayer).toBeUndefined();
  });
});
