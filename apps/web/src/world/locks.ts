import { ACHIEVEMENTS, unlockNeed, type BlockType, type UnlockProgress } from '@typeguru/core';

type Format = (n: number) => string;

/** what a person has of an achievement's measure, as it is shown (whole WPM, accuracy to a tenth) */
function have(stat: (typeof ACHIEVEMENTS)[keyof typeof ACHIEVEMENTS]['stat'], p: UnlockProgress, fmt: Format): string {
    switch (stat) {
        case 'bestWpm':
            return fmt(Math.floor(p.bestWpm ?? 0));
        case 'bestAccuracy':
            return fmt(Math.floor((p.bestAccuracy ?? 0) * 10) / 10);
        case 'lessons':
            return fmt(p.lessons);
        case 'alphabet':
            return fmt(p.letters);
        default:
            return fmt(p[stat] ?? 0);
    }
}

/** D167/D172: the notice of a piece this person may not place yet: what opens it and how far they are (i18n key and values) */
export function lockText(
    b: BlockType,
    p: UnlockProgress,
    name: string,
    fmt: Format,
    t: (key: string, values: Record<string, string>) => string,
): { key: string; values: Record<string, string | number> } {
    if (b.achievement) {
        const { stat, need } = ACHIEVEMENTS[b.achievement];
        return {
            key: 'world.lockedAchievement',
            values: {
                name,
                goal: t(`world.achievementGoal.${stat}`, { need: fmt(need) }),
                have: t(`world.achievementHave.${stat}`, { have: have(stat, p, fmt) }),
            },
        };
    }
    const need = unlockNeed(b.unlock!);
    return { key: 'world.locked', values: { name, letters: need.letters, lessons: need.lessons, haveLetters: p.letters, haveLessons: p.lessons } };
}

/** the short line on a locked palette card (i18n key and values) */
export function lockShort(b: BlockType, fmt: Format): { key: string; values: Record<string, string | number> } {
    if (b.achievement) {
        const { stat, need } = ACHIEVEMENTS[b.achievement];
        return { key: `world.achievementShort.${stat}`, values: { need: need >= 1_000_000 ? `${need / 1_000_000}M` : fmt(need) } };
    }
    return { key: 'world.lockedShort', values: { letters: unlockNeed(b.unlock!).letters } };
}
