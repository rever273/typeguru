/** What the lesson reads from the server besides its text: today's typing time, the daily goal, the accuracy limit, the sounds. */
import { DEFAULT_MIN_ACCURACY } from '@typeguru/core';
import { DEFAULT_DAILY_GOAL_MINUTES, type TypingLanguage } from '@typeguru/contracts';
import { useEffect, useRef, useState } from 'react';
import * as api from '../../api';

export function useLessonSettings(planLang: TypingLanguage | undefined, offline: boolean, test: boolean, ownerTag?: string) {
    const [dailySeconds, setDailySeconds] = useState<number | null>(null);
    // what the last answer said, for the first paint: before this lesson's own request is answered
    const [kept] = useState(() => api.knownSettings(ownerTag));
    // minutes from Settings; 0 = no daily goal, nothing is shown
    const [dailyGoal, setDailyGoal] = useState(kept?.typingDailyGoalMinutes ?? DEFAULT_DAILY_GOAL_MINUTES);
    // the accuracy limit from Settings, until a report says it
    const [minAccuracy, setMinAccuracy] = useState(kept?.typingKeysMinAccuracy != null ? kept.typingKeysMinAccuracy / 100 : DEFAULT_MIN_ACCURACY);
    useEffect(() => {
        let cancelled = false;
        // a test does not count for the daily goal and does not show it
        if (!offline && !test)
            void api
                .fetchStats('7', planLang)
                .then(async (stats) => {
                    if (stats.rebuilding) return;
                    let seconds = stats.series.daily.at(-1)?.activeSeconds ?? 0;
                    for (const other of stats.languages ?? [])
                        if (other !== stats.language) seconds += (await api.fetchStats('7', other)).series.daily.at(-1)?.activeSeconds ?? 0;
                    if (!cancelled) setDailySeconds(seconds);
                })
                .catch(() => undefined);
        return () => {
            cancelled = true;
        };
    }, [offline, test, planLang]);
    const soundsRef = useRef(kept?.typingSoundsEnabled ?? true);
    useEffect(() => {
        if (offline) return;
        void api
            .fetchSettings()
            .then((s) => {
                soundsRef.current = s.values.typingSoundsEnabled ?? true;
                setDailyGoal(s.values.typingDailyGoalMinutes ?? DEFAULT_DAILY_GOAL_MINUTES);
                if (s.values.typingKeysMinAccuracy != null) setMinAccuracy(s.values.typingKeysMinAccuracy / 100);
            })
            .catch(() => {});
    }, []);
    return { dailySeconds, dailyGoal, minAccuracy, soundsRef };
}
