const STORAGE_KEY = 'tg_chat_notification_sound';

export const readChatSound = (): boolean => {
  try { return localStorage.getItem(STORAGE_KEY) === '1'; } catch { return false; }
};

export const saveChatSound = (enabled: boolean): void => {
  try { localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0'); } catch { /* storage is optional */ }
};

/** A short generated chime: no audio file or network request is needed. */
export class ChatNotificationSound {
  private context: AudioContext | null = null;

  unlock(): void {
    try {
      this.context ??= new AudioContext();
      if (this.context.state === 'suspended') void this.context.resume().catch(() => {});
    } catch { /* sound is optional */ }
  }

  play(): void {
    const ctx = this.context;
    if (!ctx || ctx.state !== 'running') return;
    try {
      const tone = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = ctx.currentTime;
      tone.type = 'sine';
      tone.frequency.setValueAtTime(660, start);
      tone.frequency.setValueAtTime(880, start + 0.08);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.07, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.2);
      tone.connect(gain).connect(ctx.destination);
      tone.start(start);
      tone.stop(start + 0.21);
    } catch { /* chat remains usable without audio */ }
  }

  close(): void {
    const ctx = this.context;
    this.context = null;
    if (ctx && ctx.state !== 'closed') void ctx.close().catch(() => {});
  }
}
