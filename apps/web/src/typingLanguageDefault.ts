import * as api from './api';
import { TypingLanguageSchema } from '@typeguru/contracts';

const STARTED = 'tg_typing_started';
let started = false;
let switching = false;
export const setLayoutSwitching = (value: boolean): void => { switching = value; };
export const isLayoutSwitching = (): boolean => switching;
export function markTypingStarted(): void {
  started = true;
  try { localStorage.setItem(STARTED, '1'); } catch { /* unavailable */ }
}
export function hasStartedTyping(): boolean {
  try { return started || localStorage.getItem(STARTED) === '1'; } catch { return started; }
}

/** the typing language of an interface language; null for one that has none (Chinese, Hindi) */
export const typingLanguageOf = (code: string | null) => TypingLanguageSchema.safeParse(code).data ?? null;

/** Only untouched learners with no explicit selection follow a supported interface language. */
export async function followInterfaceLanguage(code: string): Promise<boolean> {
  const wanted = typingLanguageOf(code);
  if (hasStartedTyping() || !wanted) return false;
  const [settings, stats, me] = await Promise.all([api.fetchPracticeSettings(), api.fetchStats('all'), api.fetchMe()]);
  // An account may have an unfinished lesson on another device, which this browser cannot see.
  if (hasStartedTyping() || !me.guest || stats.rebuilding || (stats.languages?.length ?? 0) > 0) return false;
  if (settings.values.typingLanguage !== undefined && settings.values.typingLanguageAuto !== true) return false;
  if ((settings.values.typingLanguage ?? 'en') === code) return false;
  const saved = await api.savePracticeSettings(settings.revision ?? null, { typingLanguage: wanted, typingLanguageAuto: true });
  if (hasStartedTyping()) {
    // A key may have arrived while the update was in flight; the revision guard prevents undoing a later explicit choice.
    await api.savePracticeSettings(saved.revision ?? null, { typingLanguage: settings.values.typingLanguage ?? 'en', typingLanguageAuto: true });
    return false;
  }
  return true;
}
