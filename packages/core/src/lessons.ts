/**
 * Key Builder lessons, as pure functions. The raw facts are the finished lessons and their per-letter facts;
 * the open keys, the focused key and the forecast are derived from the owner's running state (state.ts: the fold of those facts), which
 * the caller (the Worker) keeps next to them. The functions taking `records` fold the lessons first and then do the same work, so there is
 * one implementation. Nothing here touches storage, the clock or a random source.
 */
export {
    ACTIVE_SLACK_MS,
    BASELINE_WPM,
    DEFAULT_GOAL_WPM,
    DEFAULT_TARGET_WPM,
    LESSON_CHARS,
    LessonRuleError,
    MIN_MS_PER_CHAR,
    MIN_RECENT,
    RECENT_LESSONS,
    stateOf,
    type ActiveLesson,
    type KeySettings,
    type LessonRecord,
    type LetterFact,
    type PairFact,
} from './lessons/records.js';
export * from './lessons/keysNow.js';
export * from './lessons/plan.js';
export * from './lessons/validate.js';
export * from './lessons/complete.js';
