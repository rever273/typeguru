import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { accuracyOf, attemptSteps, copyProgress, handChanges, recallPlace, rowChanges, shiftedLabels, shiftRightHand, traceWord } from "../src/blog/visuals";
import { BlogFigure } from "../src/blog/BlogVisuals";
import type { BlogLanguage } from "../src/blog/content";
import { blogContent } from "../src/blog/allContent";
import { Blog, blogGroups, richText } from "../src/pages/Blog";

describe("blog figures", () => {
  it("distinguishes an unfinished sample, changed punctuation, extra input and composed accents", () => {
    expect(copyProgress('"don\'t"', '"don')).toBe("partial");
    expect(copyProgress('"don\'t"', '"don’t"')).toBe(5);
    expect(copyProgress('a\nb', 'a b')).toBe(2);
    expect(copyProgress('mañana', 'man\u0303ana')).toBe("complete");
    expect(copyProgress('🛶', '🛶 ')).toBe(2);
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

  it("place letters on the blank grid", () => {
    expect(recallPlace("v")).toEqual({ row: 2, index: 3 });
    expect(recallPlace("M")).toEqual({ row: 2, index: 6 });
  });

  it("render every kind of figure without a browser", () => {
    for (const visual of [
      { kind: "fingers", layout: "standard", letters: "byp" },
      { kind: "keys", layouts: ["standard", "colemak"], sets: [{ keys: "zxcv", label: "Z X C V" }], words: ["start"], blank: true },
      { kind: "keys", layouts: ["standard", "uk"], geometries: ["ansi", "iso"], sets: [{ keys: "2'", label: "2 '" }] },
      { kind: "return", sentence: "Jill had a salad." },
      { kind: "tally", text: "red tree", letter: "e" },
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
        for (const link of article.related ?? []) expect(text!.articles.some((other) => link.href.endsWith(`/blog/${other.slug}/`))).toBe(true);
      }
    }
  });
});
