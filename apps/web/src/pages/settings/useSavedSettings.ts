/** The training settings on the server as the page edits them: read once, every change saved by itself after a short pause. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as api from '../../api';
import { errorNote, note as message, type Note } from '../../i18n/errors';
import type { TypingSettings } from '../../api';
import { DEFAULT_DAILY_GOAL_MINUTES, DEFAULT_GOAL_WPM, layoutRecord, settingsForLayout, type TrainingTargets, type TypingLanguage } from '@typeguru/contracts';
import type { Draft } from './controls';
import { closingPatch, differences, rebased } from './patch';

const targetsOf = (v: TypingSettings): Required<TrainingTargets> => ({
    typingKeysTargetWpm: v.typingKeysTargetWpm ?? 40,
    typingKeysGoalWpm: v.typingKeysGoalWpm ?? DEFAULT_GOAL_WPM,
    typingKeysMinAccuracy: v.typingKeysMinAccuracy ?? 95,
});

const pick = (v: TypingSettings): Draft => ({
    typingLanguage: v.typingLanguage ?? 'en',
    typingLanguageAuto: v.typingLanguageAuto ?? false,
    trainingTargets: layoutRecord((lang) => targetsOf(settingsForLayout(v, lang))),
    trainingRecommendations: v.trainingRecommendations ?? true,
    typingKeysWords: v.typingKeysWords ?? 0,
    typingKeysCapitals: v.typingKeysCapitals ?? 0,
    typingKeysPunctuation: v.typingKeysPunctuation ?? 0,
    typingKeysNumbers: v.typingKeysNumbers ?? 0,
    typingKeysPseudoPercent: v.typingKeysPseudoPercent ?? null,
    typingDailyGoalMinutes: v.typingDailyGoalMinutes ?? DEFAULT_DAILY_GOAL_MINUTES,
    typingSoundsEnabled: v.typingSoundsEnabled ?? true,
});

export function useSavedSettings() {
    const [saved, setSaved] = useState<Draft | null>(null);
    const [draft, setDraft] = useState<Draft | null>(null);
    const [revision, setRevision] = useState<string | null>(null);
    const [alphabet, setAlphabet] = useState<Partial<Record<TypingLanguage, boolean>>>({});
    /** how far the keys of each practised layout are, as they stood when the page was opened */
    const [progress, setProgress] = useState<NonNullable<api.SettingsView['progress']>>({});
    const [saving, setSaving] = useState(false);
    const [msg, setMsg] = useState<Note | null>(null);
    /** raised by "Try again" after a failed first read */
    const [attempt, setAttempt] = useState(0);
    const retry = () => {
        setMsg(null);
        setAttempt((n) => n + 1);
    };

    useEffect(() => {
        api.fetchPracticeSettings()
            .then((s) => {
                const values = pick(s.values);
                setSaved(values);
                setDraft(values);
                setRevision(s.revision ?? null);
                if (s.alphabetComplete) setAlphabet(s.alphabetComplete);
                if (s.progress) setProgress(s.progress);
            })
            .catch((e) => setMsg(errorNote(e)));
    }, [attempt]);

    // leaving the page (or closing the tab) within the pause below, or while the last change is being saved, must not lose the newest one
    const sent = useRef<Draft | null>(null);
    const latest = useRef({ saved, draft, revision, saving });
    useLayoutEffect(() => {
        latest.current = { saved, draft, revision, saving };
    });
    useLayoutEffect(() => {
        const flush = () => {
            const now = latest.current;
            if (!now.saved || !now.draft || now.draft === sent.current) return;
            // a slider moved back while its first move is still being saved: the difference is from what is on its way
            const patch = differences(now.saving && sent.current ? sent.current : now.saved, now.draft);
            if (!Object.keys(patch).length) return;
            sent.current = now.draft;
            api.changePracticeSettings(now.revision, patch).catch(() => undefined);
        };
        const close = () => {
            const now = latest.current;
            const patch = now.saved && now.draft ? closingPatch(now.saved, now.saving ? sent.current : null, now.draft) : {};
            if (Object.keys(patch).length) api.saveLastPracticeSettings(patch).catch(() => undefined);
        };
        window.addEventListener('pagehide', close);
        return () => {
            flush();
            // the last change may still wait for the one before it: until both are saved, a closing tab sends it as above
            void api.settingsSaved().then(() => window.removeEventListener('pagehide', close));
        };
    }, []);

    // a short pause lets a dragged slider settle first
    useEffect(() => {
        if (!draft || !saved || saving) return;
        const patch = differences(saved, draft);
        if (!Object.keys(patch).length) return;
        const timer = window.setTimeout(() => {
            setSaving(true);
            sent.current = draft;
            api.changePracticeSettings(revision, patch)
                .then((s) => {
                    const values = pick(s.values);
                    setRevision(s.revision ?? null);
                    setSaved(values);
                    setDraft((now) => (!now || now === draft ? values : rebased(values, draft, now)));
                    setMsg(message('settings.saved'));
                })
                .catch(async (e) => {
                    setDraft((now) => (now === draft ? saved : now));
                    setMsg(errorNote(e));
                    if (!(e instanceof api.ApiRequestError) || e.status !== 409) return;
                    const current = await api.fetchPracticeSettings().catch(() => null);
                    if (!current) return;
                    const values = pick(current.values);
                    setRevision(current.revision ?? null);
                    setSaved(values);
                    setDraft(values);
                    if (current.alphabetComplete) setAlphabet(current.alphabetComplete);
                })
                .finally(() => setSaving(false));
        }, 500);
        return () => window.clearTimeout(timer);
    }, [draft, saved, revision, saving]);
    return { draft, setDraft, alphabet, progress, msg, setMsg, retry };
}
