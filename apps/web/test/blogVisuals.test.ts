import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { accuracyOf, attemptSteps, drillSpeed, drillState, handChanges, pauseSummary, recallPlace, rowChanges, shiftedLabels, shiftRightHand, traceWord } from "../src/blog/visuals";
import { BlogFigure } from "../src/blog/BlogVisuals";
import type { BlogLanguage, BlogVisual } from "../src/blog/content";
import { blogContent } from "../src/blog/allContent";
import { Blog, blogGroups, richText } from "../src/pages/Blog";

describe("blog figures", () => {
  it("mark what is typed, count only new wrong characters, and take the quotes and accents of phones", () => {
    expect(drillState("cat", "ca", "car")).toEqual({ marks: [true, true, false], pressed: 1, wrong: 1 });
    expect(drillState("cat", "car", "ca")).toMatchObject({ pressed: 0, wrong: 0 });
    expect(drillState("don't", "don", "don\u2019")).toMatchObject({ pressed: 1, wrong: 0 });
    expect(drillState("mañana", "ma", "man\u0303")).toMatchObject({ wrong: 0 });
    expect(drillState("ab", "ab", "abc")).toMatchObject({ marks: [true, true, false], wrong: 1 });
    expect(drillSpeed(200, 60_000)).toEqual({ wpm: 40, cpm: 200 });
  });

  it("count attempts as the lesson does: a miss counts, Backspace does not", () => {
    const last = (presses: string[]) => attemptSteps("cat", presses).at(-1)!;
    expect(accuracyOf(last(["c", "a", "r", "Backspace", "t"]))).toBe(75);
    expect(accuracyOf(last(["c", "a", "r", "r", "t"]))).toBe(60);
    expect(accuracyOf(last(["c", "a", "t"]))).toBe(100);
    expect(attemptSteps("cat", ["c", "a", "r", "Backspace"]).map((s) => s.result)).toEqual(["correct", "correct", "miss", "ignored"]);
  });

  it("shift only the right hand when it lands one key off", () => {
    expect(shiftRightHand("Jill had a salad.", 0)).toBe("Jill had a salad.");
    expect(shiftRightHand("Jill had a salad.", 1)).toBe("Ko;; jad a sa;ad/");
    expect(shiftRightHand("Jill had a salad.", -1)).toBe("Hukk gad a sakad,");
    expect(shiftRightHand("дом", 1, "standard", "ru")).toBe("жлм");
  });

  it("trace words with fingers and hand changes (the Canary guide's counts)", () => {
    expect(["rest", "nice", "site"].map((w) => handChanges(traceWord(w, "canary")))).toEqual([2, 2, 3]);
    expect(traceWord("b", "standard")[0]!.finger).toBe("li");
    expect(traceWord("y", "standard")[0]!.finger).toBe("ri");
    expect(traceWord("p", "standard")[0]!.finger).toBe("rp");
  });

  it("count row changes and read the Shift layer (the Colemak and US/UK guides)", () => {
    expect(rowChanges(traceWord("start", "standard"), "standard")).toBe(3);
    expect(rowChanges(traceWord("start", "colemak"), "colemak")).toBe(0);
    expect(shiftedLabels("standard").get("2")).toBe("@");
    expect(shiftedLabels("uk").get("2")).toBe('"');
    expect(shiftedLabels("uk").get("'")).toBe("@");
  });

  it("tells even pauses from uneven ones", () => {
    expect(pauseSummary([])).toBeNull();
    expect(pauseSummary([100, 120, 190])).toEqual({ min: 100, max: 190, even: true });
    expect(pauseSummary([100, 120, 500])).toMatchObject({ max: 500, even: false });
  });

  it("place letters on the blank grid", () => {
    expect(recallPlace("v")).toEqual({ row: 2, index: 3 });
    expect(recallPlace("M")).toEqual({ row: 2, index: 6 });
    expect(recallPlace("м", "standard", "ru")).toEqual({ row: 2, index: 3 });
  });

  it("render every kind of figure without a browser", () => {
    for (const visual of [
      { kind: "fingers", layout: "standard", letters: "byp" },
      { kind: "keys", layouts: ["standard", "colemak"], sets: [{ keys: "zxcv", label: "Z X C V" }], words: ["start"], blank: true },
      { kind: "keys", layouts: ["standard", "uk"], geometries: ["ansi", "iso"], sets: [{ keys: "2'", label: "2 '" }] },
      { kind: "return", sentence: "Jill had a salad." },
      { kind: "pauses", text: "red tree", letter: "e" },
      { kind: "attempts", target: "cat", scenarios: [["c", "a", "r", "Backspace", "t"]] },
      { kind: "recall", letters: "vm" },
    ] as const) {
      const html = renderToStaticMarkup(createElement(BlogFigure, { visual, captions: ["Caption"], lang: "ru" }));
      expect(html).toContain("<figure");
    }
  });
});

describe("blog list and text", () => {
  it("turns [label](/path) into links and leaves other text alone", () => {
    const html = renderToStaticMarkup(createElement("p", null, ...richText("Open [Settings](/settings) now")));
    expect(html).toBe('<p>Open <a href="/settings">Settings</a> now</p>');
    expect(renderToStaticMarkup(createElement("p", null, ...richText("**Now + * !** go")))).toBe("<p><strong>Now + * !</strong> go</p>");
  });

  it("groups articles by topic and keeps the ones without a topic", () => {
    const text = { title: "Guides", topics: [{ id: "a", title: "A", intro: "" }, { id: "b", title: "B", intro: "" }], articles: [{ slug: "x", topic: "b" }, { slug: "y" }] } as unknown as BlogLanguage;
    expect(blogGroups(text).map((g) => [g.id, g.articles.map((a) => a.slug)])).toEqual([["b", ["x"]], ["more", ["y"]]]);
  });

  // the articles are private content: checked only where they are present
  it.skipIf(!blogContent)("prerenders every article of every language", () => {
    for (const [lang, text] of Object.entries(blogContent ?? {})) {
      for (const article of text!.articles) {
        const html = renderToStaticMarkup(createElement(Blog, { lang: lang as "en", slug: article.slug, content: blogContent }));
        expect(html).toContain(article.title.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;"));
        // every key and word a figure offers is on every keyboard it shows
        for (const block of article.blocks) if ("visual" in block && block.visual.kind === "keys") block.visual.layouts.forEach((layout, i) => {
          const visual = block.visual as Extract<BlogVisual, { kind: "keys" }>;
          const typing = (typeof visual.typing === "object" ? visual.typing[i] : visual.typing) ?? "en";
          for (const word of visual.words ?? []) expect(traceWord(word, layout, "ansi", typing).length, `${lang}/${article.slug} ${layout}: ${word}`).toBe([...word.replace(/ /g, "")].length);
          for (const set of visual.sets ?? []) expect(traceWord(set.perLayout?.[layout] ?? set.keys, layout, "ansi", typing).length, `${lang}/${article.slug} ${layout}: ${set.keys}`).toBeGreaterThan(0);
        });
        for (const link of article.related ?? []) expect(text!.articles.some((other) => link.href.endsWith(`/blog/${other.slug}/`))).toBe(true);
      }
    }
  });
});
