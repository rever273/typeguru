import { describe, expect, it } from "vitest";
import { layoutRecord } from "@typeguru/contracts";
import { closingPatch, differences } from "../src/pages/settings/patch";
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
