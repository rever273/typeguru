import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chatParts, EMOJI, onlyPictures } from "../src/chat/emoji";
import { mentionFinder } from "../src/chat/mentions";
import { dayAbove, follows, speedTogether, toneOf } from "../src/chat/ChatRow";

const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();
const m = (seed: string, time: number) => ({ id: time, seed, name: seed, level: 1, text: "x", at: time });

describe("the chat as it is shown", () => {
  it("has every picture it offers", () => {
    for (const name of Object.values(EMOJI)) expect(existsSync(new URL(`../public/blocks/${name}.webp`, import.meta.url)), name).toBe(true);
  });
  it("turns known codes into pictures and leaves the rest as text", () => {
    expect(chatParts("hi :duck: at 10:30: ok :nothing: :constructor:")).toEqual([{ text: "hi " }, { emoji: "duck" }, { text: " at 10:30: ok :nothing: :constructor:" }]);
    expect(onlyPictures(chatParts(":duck: :heart:"))).toBe(true);
    expect(onlyPictures(chatParts(":duck: yes"))).toBe(false);
    expect(onlyPictures(chatParts(":duck::duck::duck::duck:"))).toBe(false);
    expect(onlyPictures(chatParts(""))).toBe(false);
  });
  it("finds the names of people a message speaks to", () => {
    const find = mentionFinder([{ name: "Ann", seed: "1" }, { name: "Ann Lee", seed: "2" }, { name: "J.R", seed: "3" }, { name: "Оля", seed: "4" }]);
    expect(find("Ann Lee, hi")).toEqual([{ text: "Ann Lee", seed: "2" }, { text: ", hi" }]);
    expect(find("hi Оля, J.R, ok")).toEqual([{ text: "hi " }, { text: "Оля", seed: "4" }, { text: ", " }, { text: "J.R", seed: "3" }, { text: ", ok" }]);
    expect(find("Ann,Оля, hi...Ann, -Ann,")).toEqual([{ text: "Ann", seed: "1" }, { text: "," }, { text: "Оля", seed: "4" }, { text: ", hi..." }, { text: "Ann", seed: "1" }, { text: ", -" }, { text: "Ann", seed: "1" }, { text: "," }]);
    // a part of a word or of a longer name, a name without the comma and a point that is not a point are only text
    for (const text of ["JoAnn, hi", "ТОля, hi", "Mary-Ann, hi", "O’Ann, hi", "Ann came", "JxR, hi"]) expect(find(text)).toEqual([{ text }]);
    expect(mentionFinder([])("Ann, hi")).toEqual([{ text: "Ann, hi" }]);
  });
  it("puts messages of one person together for five minutes, not over midnight", () => {
    expect(follows(m("a", at(5, 10)), m("a", at(5, 10, 4)))).toBe(true);
    expect(follows(m("a", at(5, 10)), m("a", at(5, 10, 6)))).toBe(false);
    expect(follows(m("a", at(5, 10)), m("b", at(5, 10, 1)))).toBe(false);
    expect(follows(m("a", at(5, 23, 58)), m("a", at(6, 0, 1)))).toBe(false);
    expect(follows(undefined, m("a", at(5, 10)))).toBe(false);
  });
  it("says the speed once for messages under one head", () => {
    const said = (seed: string, minute: number, wpm?: number) => ({ ...m(seed, at(5, 10, minute)), ...(wpm ? { wpm } : {}) });
    const list = [said("a", 0, 40), said("a", 1), said("a", 2, 60), said("b", 3, 90), said("a", 4)];
    expect([0, 3, 4].map((i) => speedTogether(list, i))).toEqual([50, 90, undefined]);
  });
  it("gives a person one of seven tones, always the same", () => {
    expect([..."0123456789abcdef"].map((digit) => toneOf(`12ab${digit}`))).toEqual([0, 1, 2, 3, 4, 5, 6, 0, 1, 2, 3, 4, 5, 6, 0, 1]);
    expect(toneOf("")).toBe(0);
  });
  it("names the day above its first message", () => {
    expect(dayAbove(m("a", at(5, 10)), m("a", at(5, 20)), at(6, 9))).toBeNull();
    expect(dayAbove(m("a", at(5, 23)), m("a", at(6, 1)), at(6, 9))).toMatch(/today/i);
    expect(dayAbove(undefined, m("a", at(5, 23)), at(6, 0, 5))).toMatch(/yesterday/i);
    expect(dayAbove(undefined, m("a", at(1, 9)), at(6, 9))).toMatch(/1/);
  });
});
