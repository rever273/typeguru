/** Counts the practice milestones of the first lessons, each once per lesson. */
/** the practice milestones already counted per lesson: a lesson started again (Ctrl+Left) mounts the game anew but is the same lesson */
const funnelSeen = new Set<string>();
export const funnelOnce = (lessonId: string, step: string): boolean => {
    const key = `${lessonId}:${step}`;
    if (funnelSeen.has(key)) return false;
    funnelSeen.add(key);
    return true;
};
