import { describe, expect, it } from "vitest";
import { LETTER_EVERY, foldLetters, letterPayment } from "../src/letters";
import { BLOCK_TYPES, RARE_PRICES, blockType, buildPrice, isSpecial, isUnlocked } from "../src/world";

describe("TG_014 letters: earning", () => {
  it("each letter makes one of itself per LETTER_EVERY clean hits, with the rest carried", () => {
    const a = foldLetters({}, [{ letter: "e", hits: 150, misses: 2 }, { letter: "q", hits: 30, misses: 0 }], "en");
    expect(a.earned).toEqual([]);
    expect(a.carry).toEqual({ e: 150, q: 30 });
    const b = foldLetters(a.carry, [{ letter: "e", hits: 260, misses: 10 }], "en");
    expect(b.earned).toEqual(["e", "e"]);
    expect(b.carry.e).toBe(150 + 260 - 2 * LETTER_EVERY);
    expect(b.carry.q).toBe(30);
  });

  it("a letter typed below 90% accuracy, outside the page's alphabet or with no hits adds nothing", () => {
    const r = foldLetters({ e: 199 }, [{ letter: "e", hits: 80, misses: 20 }, { letter: "ж", hits: 500, misses: 0 }, { letter: "t", hits: 0, misses: 3 }], "en");
    expect(r.earned).toEqual([]);
    expect(r.carry).toEqual({ e: 199 });
    expect(foldLetters({}, [{ letter: "ж", hits: 200, misses: 0 }], "ru").earned).toEqual(["ж"]);
  });
});

describe("TG_014 letters: paying", () => {
  it("takes one of each of the most plentiful kinds, then always from the most plentiful", () => {
    const album = { "en:e": 10, "en:t": 6, "en:q": 1, "ru:а": 3 };
    expect(letterPayment(album, { total: 6, kinds: 3 })).toEqual({ "en:e": 4, "en:t": 1, "ru:а": 1 });
    // the rare q is never taken while plentiful letters remain
    expect(letterPayment(album, { total: 12, kinds: 2 })!["en:q"]).toBeUndefined();
  });

  it("refuses too few letters or too few different ones", () => {
    expect(letterPayment({ "en:e": 50 }, { total: 10, kinds: 2 })).toBeNull();
    expect(letterPayment({ "en:e": 2, "en:t": 1 }, { total: 4, kinds: 1 })).toBeNull();
    expect(letterPayment({ "en:e": 2, "en:t": 2 }, { total: 4, kinds: 2 })).toEqual({ "en:e": 2, "en:t": 2 });
  });
});

describe("D191 rare pieces", () => {
  it("16 pieces in the rare category, each priced in letters (and 1 point), open to everybody, kept out of home plans", () => {
    const rare = BLOCK_TYPES.filter((t) => t.cat === "rare");
    expect(rare.map((t) => t.id).sort()).toEqual(Object.keys(RARE_PRICES).sort());
    expect(rare.length).toBe(16);
    for (const t of rare) {
      expect(t.letters, t.id).toEqual(RARE_PRICES[t.id]);
      expect(buildPrice(t), t.id).toBe(1);
      expect(isSpecial(t), t.id).toBe(true);
      expect(isUnlocked(t, { letters: 0, lessons: 0 }), t.id).toBe(true);
      expect(t.letters!.kinds).toBeLessThanOrEqual(t.letters!.total);
      // every price can be paid from one English page
      expect(t.letters!.kinds).toBeLessThanOrEqual(26);
    }
    // ordinary pieces keep their points price and no letters
    expect(buildPrice(blockType("red_brick")!)).toBe(blockType("red_brick")!.cost);
    expect(BLOCK_TYPES.filter((t) => t.letters).every((t) => t.cat === "rare")).toBe(true);
  });

  it("the tiers grow: a later piece never costs fewer letters or fewer kinds than an earlier one", () => {
    const prices = Object.values(RARE_PRICES);
    for (let i = 1; i < prices.length; i++) {
      expect(prices[i]!.total).toBeGreaterThanOrEqual(prices[i - 1]!.total);
      expect(prices[i]!.kinds).toBeGreaterThanOrEqual(prices[i - 1]!.kinds);
    }
  });
});
