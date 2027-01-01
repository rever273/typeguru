import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { thumbFor, TypingKeyboard } from "../src/components/TypingKeyboard";

// the hands as plain text: which side shows which fingers, whatever their drawing
vi.mock("../src/components/drawnHands", () => ({
  HAND_W: 115,
  HAND_H: 121,
  HandSample: () => null,
  Hand: ({ side, active }: { side: string; active: string[] }) => createElement("desc", null, `${side}=${[...active].sort().join("+")};`),
}));

const shown = (next: string, prev: string) =>
  renderToStaticMarkup(createElement(TypingKeyboard, { next, prev, lang: "de", layout: "qwertz", geometry: "iso", hands: true })).match(/<desc>.*?<\/desc>/g)!.join("");

describe("the thumbs of the drawn hands", () => {
  it("AltGr is shown with the right thumb, whatever thumb the space bar takes", () => {
    // German "@" after "l": the space bar would take the left thumb
    expect(thumbFor("l", "de", "qwertz")).toBe("l");
    expect(shown("@", "l")).toMatch(/l=(?![^;]*th)[^;]*;/);
    expect(shown("@", "l")).toMatch(/r=[^;]*th[^;]*;/);
  });

  it("the space bar keeps the thumb chosen for it", () => {
    expect(shown(" ", "l")).toMatch(/l=[^;]*th/);
    expect(shown(" ", "e")).toMatch(/r=[^;]*th/);
  });
});
