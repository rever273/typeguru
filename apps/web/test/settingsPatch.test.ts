import { describe, expect, it } from "vitest";
import { layoutRecord } from "@typeguru/contracts";
import { closingPatch, differences, rebased } from "../src/pages/settings/patch";
import type { Draft } from "../src/pages/settings/controls";

const targets = { typingKeysTargetWpm: 40, typingKeysGoalWpm: 60, typingKeysMinAccuracy: 95 };
const saved: Draft = {
  typingLanguage: "en", typingLanguageAuto: false, trainingTargets: layoutRecord(() => targets), trainingRecommendations: true, typingKeysWords: 0, typingKeysCapitals: 0,
  typingKeysPunctuation: 0, typingKeysNumbers: 0, typingKeysPseudoPercent: null, typingDailyGoalMinutes: 15, typingSoundsEnabled: true,
};

describe("what a closing Settings page sends", () => {
  it("nothing without a change, else only what changed", () => {
    expect(closingPatch(saved, null, saved)).toEqual({});
    expect(closingPatch(saved, null, { ...saved, typingKeysWords: 50 })).toEqual({ typingKeysWords: 50 });
  });

  it("names a setting put back while its change is still being saved", () => {
    const sent = { ...saved, typingSoundsEnabled: false, trainingTargets: { ...saved.trainingTargets, en: { ...targets, typingKeysGoalWpm: 80 } } };
    const draft = { ...saved, typingKeysWords: 50, trainingTargets: { ...saved.trainingTargets, ru: { ...targets, typingKeysTargetWpm: 30 } } };
    expect(differences(saved, draft)).not.toHaveProperty("typingSoundsEnabled");
    expect(closingPatch(saved, sent, draft)).toEqual({ typingKeysWords: 50, typingSoundsEnabled: true, trainingTargets: { en: { typingKeysGoalWpm: 60 }, ru: { typingKeysTargetWpm: 30 } } });
  });
});

describe("the answer of a save, while more has been changed", () => {
  it("keeps the later changes on top, and what another device changed stays", () => {
    const sent = { ...saved, typingSoundsEnabled: false };
    const now = { ...sent, typingDailyGoalMinutes: 30, trainingTargets: { ...saved.trainingTargets, ru: { ...targets, typingKeysGoalWpm: 70 } } };
    // another device has set 80 words and an English goal meanwhile
    const answer = { ...sent, typingKeysWords: 80, trainingTargets: { ...saved.trainingTargets, en: { ...targets, typingKeysGoalWpm: 90 } } };
    const result = rebased(answer, sent, now);
    expect(result).toMatchObject({ typingKeysWords: 80, typingDailyGoalMinutes: 30, typingSoundsEnabled: false });
    expect(result.trainingTargets.en.typingKeysGoalWpm).toBe(90);
    expect(result.trainingTargets.ru.typingKeysGoalWpm).toBe(70);
    expect(differences(answer, result)).toEqual({ typingDailyGoalMinutes: 30, trainingTargets: { ru: { typingKeysGoalWpm: 70 } } });
  });
});
