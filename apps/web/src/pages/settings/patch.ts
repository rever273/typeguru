import { layoutRecord, TRAINING_TARGET_FIELDS, TYPING_LANGUAGES, type TypingSettings } from '@typeguru/contracts';
import type { Draft } from './controls';

/** the fields to send so that `saved` becomes `draft` */
export const differences = (saved: Draft, draft: Draft): TypingSettings => {
    const { trainingTargets, ...common } = draft;
    const out: TypingSettings = Object.fromEntries(Object.entries(common).filter(([field, value]) => saved[field as keyof typeof common] !== value));
    for (const lang of TYPING_LANGUAGES) {
        const changed = TRAINING_TARGET_FIELDS.filter((field) => saved.trainingTargets[lang][field] !== trainingTargets[lang][field]);
        if (changed.length) (out.trainingTargets ??= {})[lang] = Object.fromEntries(changed.map((field) => [field, trainingTargets[lang][field]]));
    }
    return out;
};

/** the server's answer with what was changed since `sent` on top: changes of another tab or device stay */
export const rebased = (values: Draft, sent: Draft, now: Draft): Draft => {
    const { trainingTargets, ...common } = differences(sent, now);
    return { ...values, ...(common as Partial<Draft>), trainingTargets: layoutRecord((lang) => ({ ...values.trainingTargets[lang], ...trainingTargets?.[lang] })) };
};

/**
 * What a closing page sends: everything since the last answer, also the fields of a save still on its way (`sent`). That save may arrive before this or
 * after it, so a field it changes is named here even when the person has put it back.
 */
export const closingPatch = (saved: Draft, sent: Draft | null, draft: Draft): TypingSettings => {
    const own = differences(saved, draft);
    const back = sent ? differences(sent, draft) : {};
    const trainingTargets = Object.fromEntries(
        TYPING_LANGUAGES.map((lang) => [lang, { ...own.trainingTargets?.[lang], ...back.trainingTargets?.[lang] }]).filter(([, targets]) => Object.keys(targets!).length),
    );
    return { ...own, ...back, ...(Object.keys(trainingTargets).length ? { trainingTargets } : {}) };
};
