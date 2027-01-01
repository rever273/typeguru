import { lazy } from 'react';
import type { WorldState, WorldWallet } from '@typeguru/contracts';
import type { PaletteTab, UnlockProgress } from '@typeguru/core';
import type { Block } from './engine';

/** TypeWorld page settings: its kinds of change, the keys it keeps in this browser, the palette icons and the help list. */

export type Mode = 'build' | 'destroy';
/** rot: the turn to build with (wall decor turns itself to face away from its wall) */
export type Target = { kind: 'build'; x: number; y: number; z: number; rot: number } | { kind: 'destroy'; block: Block };
/** the line under the world for what the pointer is over (a translation key, its values, and the cell) */
export type HoverLine = { key: string; values?: Record<string, unknown>; bad: boolean; at?: [number, number, number] };
/** the page's current choices, read by callbacks the engine keeps (they must not see an old render's values) */
export interface LiveView { mode: Mode; typeId: string | null; rot: number; state: WorldState | null; adminOn: boolean; ideasOpen: boolean }
/** a dev-only preview of a home theme (?goalPreview=home-themes), loaded only when asked for */
export const PreviewHome = import.meta.env.DEV && ['home-themes','home-tight','home-pending'].includes(new URLSearchParams(location.search).get('goalPreview') ?? '')
    ? lazy(() => import('./goals/PreviewHome')) : null;
/** the first opening, step by step: the state, then the map around the first view, then its drawing (share: the bar, 0..1) */
export interface Opening { step: 'connect' | 'map' | 'draw'; share: number }
export interface Notice {
    key: string;
    values?: Record<string, unknown>;
    tone: 'info' | 'bad';
    practice?: boolean;
    login?: boolean;
    idea?: string;
}

export const CAMERA_KEY = 'tg_world_camera';
/** the tiles of the remembered view and their keys: a reload draws them at once from the browser's cache (sync.ts warm) */
export const TILES_KEY = 'tg_world_tiles';
/** where the account's own home was last (the world opens there at once when asked to; checked with the server right after) */
export const HOME_AT_KEY = 'tg_world_home_at';
export const HOME_TILES_KEY = 'tg_world_home_tiles';
/** the loading line of the first opening goes away after this long at the latest */
export const OPENING_MS = 30_000;
export const RECENT_KEY = 'tg_world_recent';
/** how many of the blocks used last the palette keeps */
export const RECENT_BLOCKS = 15;
export const DESTROY_KEY = 'tg_world_destroy_ok';
const SEED_KEY = 'tg_world_seed';
export const DRAG_KEY = 'tg_world_drag_rotate';
export const SOUND_KEY = 'tg_world_sound';
// D145: a new key, so the plain look saved as a phone's old default is not kept; only a choice (or a slow device) is saved
export const QUALITY_KEY = 'tg_world_quality_v2';
/** ?worldDebug in the address: the measurements panel over the map (technical, not translated; nothing is sent anywhere) */
export const DEBUG_PANEL = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('worldDebug');
/** two small plain values (a hover line, a price tag) are the same */
export const sameValue = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);
// D151: an administrator's switch between admin mode and ordinary play, and the one-time note after a person's first block
export const ADMIN_KEY = 'tg_world_admin_mode';
export const FIRST_KEY = 'tg_world_first_block';
export const ALBUM_HINT_PREFIX = 'tg_world_album_hint.';
export const ALBUM_HINT_MS = 4_500;
/** TG_013: the one-time invitation to design a home is dismissed for good on this device */
export const INVITE_KEY = 'tg_world_home_invite';

/** TG_013 stage 2/3: the home design being tried (kept so it survives closing the panel), and a try kept through signing in */
export const DRAFT_KEY = 'tg_world_home_draft';
export const TRY_KEY = 'tg_world_try_resume';
/** TG_013 stage 5: the ordinary building guide kept on this device (by account context), the home guide's view settings, and the mark left when going to practise */
export const GUIDE_KEY = 'tg_world_guide';
export const GUIDE_HOME_KEY = 'tg_world_guide_home';
export const GUIDE_BACK_KEY = 'tg_world_guide_back';
/** TG_013 stage 7: open the world at the account's own home (an explicit shared link always wins) */
export const ENTRY_KEY = 'tg_world_entry_home';
export type TryTarget = { kind: 'home' } | { kind: 'idea'; id: string };
/** D153: whether the small map is shown */
export const MAP_KEY = 'tg_world_map';
/** D243: how long Undo stays after the last change; a removal is sent when it goes */
export const UNDO_SECONDS = 8;
/** the last own changes, builds and removals, that Undo takes back, newest first, one a press (a build also within a minute: the server's limit) */
export const UNDO_STEPS = 10;
/** a removal is not kept from the others longer than this, however long the person goes on */
export const REMOVAL_WAIT_MS = 20_000;
/** the shortest time between two changes sent (the server takes 8 in 2 s) */
export const SEND_GAP_MS = 260;
export const store = {
    get<T>(key: string, fallback: T): T {
        try {
            const v = localStorage.getItem(key);
            return v == null ? fallback : (JSON.parse(v) as T);
        } catch {
            return fallback;
        }
    },
    set(key: string, value: unknown): void {
        try {
            localStorage.setItem(key, JSON.stringify(value));
        } catch {
            /* unavailable */
        }
    },
    remove(key: string): void {
        try {
            localStorage.removeItem(key);
        } catch {
            /* unavailable */
        }
    },
};
export const requestId = (): string => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`);
export const seedOf = (): number => {
    let s = store.get<number>(SEED_KEY, 0);
    if (!s) store.set(SEED_KEY, (s = 1 + Math.floor(Math.random() * 1_000_000)));
    return s;
};

// D199: the palette tabs, in three groups (core PALETTE_GROUPS)
export const TAB_ICONS: Record<PaletteTab | 'all', string> = {
    all: 'pi-th-large',
    terrain: 'pi-terrain',
    stoneWood: 'pi-stone',
    walls: 'pi-brick',
    architecture: 'pi-landmark',
    floors: 'pi-road',
    facade: 'pi-building',
    interior: 'pi-home',
    light: 'pi-lamp',
    nature: 'pi-tree',
    street: 'pi-city',
    seaWinter: 'pi-anchor',
    letters: 'pi-key-a',
    unique: 'pi-crown',
    rare: 'pi-star',
    wonders: 'pi-sparkles',
};
export const SUB_ORDER = ['outdoor', 'indoor', 'wall', 'furniture'];

/** the short controls list: a phone gets only what a finger does; the full rules are in the description of TypeWorld */
export const HELP_MOUSE = [
    ['click', 'pi-plus-circle'],
    ['under', 'pi-arrow-down'],
    ['drag', 'pi-arrows-alt'],
    ['pan', 'pi-sync'],
    ['zoom', 'pi-search-plus'],
    ['keys', 'pi-keyboard'],
    ['look', 'pi-eye'],
    ['rules', 'pi-info-circle'],
] as const;
export const HELP_TOUCH = [
    ['touch', 'pi-mobile'],
    ['look', 'pi-eye'],
    ['rules', 'pi-info-circle'],
] as const;

export const EMPTY_WALLET: WorldWallet = { balance: 0, earned: 0, buildSpent: 0, destroySpent: 0, built: 0, destroyed: 0 };
export const NO_PROGRESS: UnlockProgress = { letters: 0, lessons: 0 };
