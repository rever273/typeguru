import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ fetchPracticeSettings: vi.fn(), fetchStats: vi.fn(), fetchMe: vi.fn(), savePracticeSettings: vi.fn() }));
vi.mock('../src/api', () => api);

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => data.set(k, v) });
  api.fetchPracticeSettings.mockResolvedValue({ values: {}, revision: '1' });
  api.fetchStats.mockResolvedValue({ languages: [], rebuilding: false });
  api.fetchMe.mockResolvedValue({ guest: true });
  api.savePracticeSettings.mockResolvedValue({ revision: '2' });
});

describe('following the interface language', () => {
  it('sets and then changes a provisional supported layout', async () => {
    const { followInterfaceLanguage } = await import('../src/typingLanguageDefault');
    expect(await followInterfaceLanguage('ru')).toBe(true);
    expect(api.savePracticeSettings).toHaveBeenCalledWith('1', { typingLanguage: 'ru', typingLanguageAuto: true });
    api.fetchPracticeSettings.mockResolvedValue({ values: { typingLanguage: 'ru', typingLanguageAuto: true }, revision: '2' });
    for (const code of ['es', 'de', 'fr', 'pt']) expect(await followInterfaceLanguage(code), code).toBe(true);
    expect(api.savePracticeSettings).toHaveBeenLastCalledWith('2', { typingLanguage: 'pt', typingLanguageAuto: true });
  });
  it('does not replace a manual selection, a completed lesson, or an unsupported language', async () => {
    const { followInterfaceLanguage } = await import('../src/typingLanguageDefault');
    api.fetchPracticeSettings.mockResolvedValue({ values: { typingLanguage: 'en' }, revision: '1' });
    expect(await followInterfaceLanguage('ru')).toBe(false);
    api.fetchPracticeSettings.mockResolvedValue({ values: {}, revision: '1' });
    api.fetchStats.mockResolvedValue({ languages: ['en'], rebuilding: false });
    expect(await followInterfaceLanguage('es')).toBe(false);
    expect(await followInterfaceLanguage('zh')).toBe(false);
    api.fetchStats.mockResolvedValue({ languages: [], rebuilding: false });
    api.fetchMe.mockResolvedValue({ guest: false });
    expect(await followInterfaceLanguage('ru')).toBe(false);
    expect(api.savePracticeSettings).not.toHaveBeenCalled();
  });
  it('does not change the layout after typing begins, including while reads are in flight', async () => {
    const { followInterfaceLanguage, markTypingStarted } = await import('../src/typingLanguageDefault');
    let release!: (value: unknown) => void;
    api.fetchStats.mockReturnValue(new Promise((resolve) => { release = resolve; }));
    const pending = followInterfaceLanguage('ru');
    markTypingStarted();
    release({ languages: [], rebuilding: false });
    expect(await pending).toBe(false);
    expect(api.savePracticeSettings).not.toHaveBeenCalled();
  });
  it('reverts its provisional update if typing begins while saving', async () => {
    const { followInterfaceLanguage, markTypingStarted } = await import('../src/typingLanguageDefault');
    api.savePracticeSettings.mockImplementationOnce(async () => { markTypingStarted(); return { revision: '2' }; });
    expect(await followInterfaceLanguage('ru')).toBe(false);
    expect(api.savePracticeSettings).toHaveBeenLastCalledWith('2', { typingLanguage: 'en', typingLanguageAuto: true });
  });
});
