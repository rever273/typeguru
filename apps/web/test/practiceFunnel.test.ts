import { beforeEach, describe, expect, it, vi } from 'vitest';

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal('window', { location: { hostname: 'typeguru.org', href: 'https://typeguru.org/' } });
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
