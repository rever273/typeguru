/**
 * The keyboard shortcuts of the main menu, the practice and TypeWorld: what can be done, with which keys, and which keys a person may choose. The choice
 * is kept in this browser; only what differs from the defaults is stored.
 *
 * A shortcut is a text such as "Ctrl+ArrowLeft" or "KeyR": the modifiers in the order Ctrl, Alt, Shift, then the key.
 */
import { useSyncExternalStore } from 'react';

const DEFAULTS = {
    practice: {
        restart: 'Ctrl+ArrowLeft',
        newText: 'Ctrl+ArrowRight',
        focus: 'Ctrl+ArrowUp',
        keyboard: 'Ctrl+ArrowDown',
        pause: 'Escape',
    },
    world: {
        rotate: 'KeyR',
        build: 'KeyB',
        destroy: 'KeyX',
        undo: 'Ctrl+KeyZ',
        practice: 'KeyP',
        cancel: 'Escape',
        left: 'ArrowLeft',
        right: 'ArrowRight',
        up: 'ArrowUp',
        down: 'ArrowDown',
    },
    menu: {
        practice: 'Alt+KeyP',
        test: 'Alt+KeyT',
        world: 'Alt+KeyW',
        stats: 'Alt+KeyA',
        top: 'Alt+KeyO',
        chat: 'Alt+KeyC',
        settings: 'Alt+KeyG',
    },
} as const;

export type HotkeyScope = keyof typeof DEFAULTS;
export type HotkeyAction<S extends HotkeyScope = HotkeyScope> = S extends HotkeyScope ? keyof (typeof DEFAULTS)[S] : never;
type Chosen = { [S in HotkeyScope]: Partial<Record<string, string>> };
/** why a shortcut cannot be taken; `taken` names the action that has it */
export type HotkeyRefusal = { why: 'typing' | 'reserved' } | { why: 'taken'; scope: HotkeyScope; by: string };

export const HOTKEY_SCOPES = Object.keys(DEFAULTS) as HotkeyScope[];
export const hotkeyActions = (scope: HotkeyScope): string[] => Object.keys(DEFAULTS[scope]);
const defaultOf = (scope: HotkeyScope, action: string): string => (DEFAULTS[scope] as Record<string, string>)[action]!;

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

type KeyPress = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'> & Partial<Pick<KeyboardEvent, 'getModifierState' | 'isComposing'>>;

/**
 * The shortcut of a key press, or null for a modifier alone and for typing with AltGr. A Latin letter goes by the letter (Dvorak has them
 * elsewhere), a letter of another alphabet and any other character by the key's place. On a Mac Cmd counts as Ctrl.
 */
export function comboOf(e: KeyPress, mac: boolean = isMac): string | null {
    if (e.isComposing || e.getModifierState?.('AltGraph') || (e.metaKey && !mac)) return null;
    if (['Control', 'Alt', 'AltGraph', 'Shift', 'Meta', 'OS', 'Process', 'Unidentified', ''].includes(e.key)) return null;
    let key = e.key;
    if (/^[a-z]$/i.test(key)) key = `Key${key.toUpperCase()}`;
    // a mark on the place of a Latin letter (the comma of Dvorak on W) is that mark, not the letter
    else if (key === 'Dead' || (key.length === 1 && !(e.code.startsWith('Key') && /^[!-~]$/.test(key)))) key = e.code;
    if (!key) return null;
    return `${e.ctrlKey || e.metaKey ? 'Ctrl+' : ''}${e.altKey ? 'Alt+' : ''}${e.shiftKey ? 'Shift+' : ''}${key}`;
}

const split = (combo: string) => {
    const [, mods, key] = /^((?:Ctrl\+)?(?:Alt\+)?(?:Shift\+)?)(.+)$/.exec(combo) ?? ['', '', combo];
    return { ctrl: mods!.includes('Ctrl'), alt: mods!.includes('Alt'), shift: mods!.includes('Shift'), key: key! };
};

/** a key that types a character, or that a lesson uses while typing (Enter does neither: no text has a line break) */
const TYPES = /^(.|Key[A-Z]|Digit\d|Numpad.+|Space|Backspace|Minus|Equal|Bracket(Left|Right)|Backquote|Backslash|Semicolon|Quote|Comma|Period|Slash|Intl\w+)$/;
/** with Ctrl: tabs, windows, the address, a reload, the zoom, copy and paste */
const BROWSER_CTRL = /^(Key[ACHLMNQRTVWX]|Digit\d|Numpad(\d|Add|Subtract)|Minus|Equal|Tab|F4|Enter)$/;
const LOCKS = /^(CapsLock|NumLock|ScrollLock|ContextMenu|PrintScreen|F5|F11|F12)$/;

/** whether these keys may serve this action at all; other actions are not looked at */
export function keysRefused(scope: HotkeyScope, action: string, combo: string): 'typing' | 'reserved' | null {
    const { ctrl, alt, key } = split(combo);
    // Alt with a character is typing too: AltGr is Ctrl+Alt on Windows, and Option types marks on a Mac
    if (scope === 'practice' && TYPES.test(key) && (!ctrl || alt)) return 'typing';
    // the menu works on every page, so also where a text is typed (Ctrl+Alt is AltGr); Alt+D, E and F belong to the browser
    if (scope === 'menu') {
        if (TYPES.test(key) && ctrl === alt) return 'typing';
        if (alt && /^Key[DEF]$/.test(key)) return 'reserved';
        if (!ctrl && !alt && /^(Enter|Tab|Arrow.+|Home|End|Page.+|Delete)$/.test(key)) return 'reserved';
    }
    if (LOCKS.test(key) || (ctrl && BROWSER_CTRL.test(key))) return 'reserved';
    if (alt && /^(F4|Tab|Space|ArrowLeft|ArrowRight)$/.test(key)) return 'reserved';
    // Esc closes windows and leaves the typing mode, so only the actions that have it from the start may use it
    if (key === 'Escape' && combo !== defaultOf(scope, action)) return 'reserved';
    // these press the focused button of the page or move the focus
    if (scope === 'world' && !ctrl && /^(Enter|Space|Tab)$/.test(key)) return 'reserved';
    return null;
}

const STORAGE_KEY = 'tg_hotkeys';
const EVENT = 'tg:hotkeys';
const none = (): Chosen => ({ menu: {}, practice: {}, world: {} });

/** the stored choice without anything that is not allowed (an older version, a changed storage) */
export function parseHotkeys(raw: string | null): Chosen {
    const chosen = none();
    try {
        const saved = JSON.parse(raw ?? 'null') as Record<string, Record<string, unknown> | undefined> | null;
        for (const scope of HOTKEY_SCOPES)
            for (const action of hotkeyActions(scope)) {
                const combo = saved?.[scope]?.[action];
                if (typeof combo === 'string' && combo !== defaultOf(scope, action) && !keysRefused(scope, action, combo)) chosen[scope][action] = combo;
            }
    } catch {
        /* not JSON: the defaults */
    }
    return chosen;
}

let current: Chosen | null = null;
function read(): Chosen {
    if (current) return current;
    try {
        current = parseHotkeys(localStorage.getItem(STORAGE_KEY));
    } catch {
        current = none();
    }
    return current;
}
function save(next: Chosen): void {
    current = next;
    try {
        if (HOTKEY_SCOPES.every((scope) => Object.keys(next[scope]).length === 0)) localStorage.removeItem(STORAGE_KEY);
        else localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
        /* unavailable: for this visit only */
    }
    window.dispatchEvent(new Event(EVENT));
}
// a choice made in another tab reaches this one at once
if (typeof window !== 'undefined')
    window.addEventListener('storage', (event) => {
        if (event.key !== null && event.key !== STORAGE_KEY) return;
        current = null;
        window.dispatchEvent(new Event(EVENT));
    });

export const hotkeyOf = (scope: HotkeyScope, action: string): string => read()[scope][action] ?? defaultOf(scope, action);

/** the action of a scope that has these keys; a chosen shortcut goes before a default one */
const holderOf = (scope: HotkeyScope, combo: string): string | undefined => {
    const actions = hotkeyActions(scope);
    return actions.find((a) => read()[scope][a] === combo) ?? actions.find((a) => hotkeyOf(scope, a) === combo);
};

/**
 * What a key press does. In TypeWorld a held Shift only moves the target under the block, so the keys work with it as well; not Undo, which has
 * no target: Ctrl+Shift+Z means "redo" elsewhere and must not take back one more change.
 */
export function hotkeyAction<S extends HotkeyScope>(scope: S, e: KeyPress): HotkeyAction<S> | undefined {
    const combo = comboOf(e);
    if (!combo) return undefined;
    // the keys of the menu that a person had given to another place before the menu had any stay there
    if (scope === 'menu' && HOTKEY_SCOPES.some((other) => other !== 'menu' && Object.values(read()[other]).includes(combo))) return undefined;
    const exact = holderOf(scope, combo);
    if (exact || scope !== 'world' || !e.shiftKey) return exact as HotkeyAction<S> | undefined;
    const shifted = holderOf(scope, combo.replace('Shift+', ''));
    return (shifted === 'undo' ? undefined : shifted) as HotkeyAction<S> | undefined;
}

/** gives an action new keys; the reason when they cannot be taken (nothing is changed then) */
export function setHotkey(scope: HotkeyScope, action: string, combo: string): HotkeyRefusal | null {
    const why = keysRefused(scope, action, combo);
    if (why) return { why };
    // the keys of the menu work everywhere, so they are taken for the practice and the world too
    for (const place of HOTKEY_SCOPES.filter((s) => s === scope || s === 'menu' || scope === 'menu')) {
        const by = hotkeyActions(place).find((other) => (place !== scope || other !== action) && hotkeyOf(place, other) === combo);
        if (by) return { why: 'taken', scope: place, by };
    }
    const chosen = { ...read()[scope] };
    if (combo === defaultOf(scope, action)) delete chosen[action];
    else chosen[action] = combo;
    save({ ...read(), [scope]: chosen });
    return null;
}

export const resetHotkeys = (): void => save(none());
const isChanged = (): boolean => HOTKEY_SCOPES.some((scope) => Object.keys(read()[scope]).length > 0);

const NAMES: Record<string, string> = {
    ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Escape: 'Esc', Delete: 'Del', Insert: 'Ins', PageUp: 'PgUp', PageDown: 'PgDn',
    Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backquote: '`', Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/',
};
/** a shortcut as the page shows it: "Ctrl+←", "R" */
export function hotkeyName(combo: string, mac: boolean = isMac): string {
    const { ctrl, alt, shift, key } = split(combo);
    const name = NAMES[key] ?? key.replace(/^(Key|Digit)(?=.$)/, '').replace(/^Numpad/, 'Num ');
    return [ctrl && (mac ? '⌘' : 'Ctrl'), alt && 'Alt', shift && 'Shift', name].filter(Boolean).join('+');
}

const subscribe = (changed: () => void) => {
    window.addEventListener(EVENT, changed);
    return () => window.removeEventListener(EVENT, changed);
};
/** the keys of an action for the attribute aria-keyshortcuts */
export const ariaKeys = (name: string): string => name.replace('Ctrl', 'Control').replace('⌘', 'Meta');
/** the names of the chosen keys, always the current ones */
export function useHotkeys(): { name: (scope: HotkeyScope, action: string) => string; changed: boolean } {
    useSyncExternalStore(subscribe, read);
    return { name: (scope, action) => hotkeyName(hotkeyOf(scope, action)), changed: isChanged() };
}
