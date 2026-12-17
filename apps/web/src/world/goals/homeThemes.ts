import { seededRandom } from '@typeguru/core';
import { goalSeed as seed } from './goalSeed';
import type { BlockGroup } from './blockGroups';

export const themes = {
    entrance: ['mail','path','lights','shade','beds','seat','garland','banner'],
    garden: ['garden','shrubs','beds','vine','fence','lamp','path','seat'],
    courtyard: ['seat','path','lamp','garden','clock','shade','garland','beds'],
    facade: ['drain','ac','banner','lights','cornice','shutters','balcony','vine'],
    workshop: ['crate','barrel','lights','sign','clock','drain','shade','ac'],
    terrace: ['balcony','shade','seat','fence','beds','garland','shutters','vine'],
    greenery: ['rock','shrubs','garden','vine','beds','path','fence','barrel'],
    street: ['path','lamp','mail','fence','sign','drain','banner','shutters'],
    lighting: ['lights','garland','lamp','path','seat','banner','balcony','clock'],
    patio: ['seat','shade','rock','barrel','lights','garden','beds','vine'],
} as const satisfies Record<string, readonly BlockGroup[]>;
export type Theme = keyof typeof themes;
export type Suggestion = typeof themes[Theme][number];
export const themeNames = Object.keys(themes) as Theme[];
export const suggestions = [...new Set(Object.values(themes).flat())];
export type Selection = { theme: Theme; items: Suggestion[] };

export const assignHomeTheme = (key: string) => themeNames[seed(key) % themeNames.length]!;

export function candidates(key: string, theme: Theme): Suggestion[] {
    const rand = seededRandom(seed(key + '.' + theme));
    const pool: Suggestion[] = [...themes[theme]];
    for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [pool[i], pool[j]] = [pool[j]!, pool[i]!];
    }
    return [...new Set([...pool, ...suggestions])];
}

export function readSelection(raw: string | null): Selection | null {
    try {
        const s: Selection = JSON.parse(raw ?? 'null');
        if (themeNames.includes(s?.theme) && Array.isArray(s.items) && s.items.length <= 6 &&
            new Set(s.items).size === s.items.length && s.items.every(id => suggestions.includes(id))) return s;
    } catch { /* fall back to a stable set */ }
    return null;
}
