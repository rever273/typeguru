import { afterEach, describe, expect, it } from "vitest";
import { comboOf, HOTKEY_SCOPES, hotkeyAction, hotkeyActions, hotkeyName, hotkeyOf, keysRefused, parseHotkeys, resetHotkeys, setHotkey } from "../src/hotkeys";

const press = (key: string, code: string, mods: { ctrl?: boolean; alt?: boolean; shift?: boolean; meta?: boolean; altGraph?: boolean } = {}) => ({
  key, code, ctrlKey: !!mods.ctrl, altKey: !!mods.alt, shiftKey: !!mods.shift, metaKey: !!mods.meta, getModifierState: () => !!mods.altGraph,
});

// the module tells the page about a change; the unit tests have no window
globalThis.window ??= new EventTarget() as Window & typeof globalThis;
afterEach(resetHotkeys);

describe("which shortcut a press is", () => {
  it("goes by the letter of a Latin layout, and by the key's place in any other", () => {
    expect(comboOf(press("b", "KeyB"))).toBe("KeyB");
    // Dvorak: the letter b is on the N key, and the W key types a comma
    expect(comboOf(press("b", "KeyN"))).toBe("KeyB");
    expect(comboOf(press(",", "KeyW"))).toBe(",");
    // Russian and Hindi
    expect(comboOf(press("\u0438", "KeyB"))).toBe("KeyB");
    expect(comboOf(press("\u0935", "KeyB"))).toBe("KeyB");
    expect(comboOf(press("\u044f", "KeyZ", { ctrl: true }))).toBe("Ctrl+KeyZ");
    expect(comboOf(press("!", "Digit1", { shift: true }))).toBe("Shift+Digit1");
  });

  it("is nothing for a modifier alone, for AltGr and for the Windows key; Cmd is Ctrl on a Mac", () => {
    expect(comboOf(press("Control", "ControlLeft", { ctrl: true }))).toBeNull();
    expect(comboOf(press("@", "KeyQ", { ctrl: true, alt: true, altGraph: true }))).toBeNull();
    expect(comboOf(press("ArrowLeft", "ArrowLeft", { meta: true }), false)).toBeNull();
    expect(comboOf(press("z", "KeyZ", { meta: true }), true)).toBe("Ctrl+KeyZ");
  });

  it("is shown in a short form", () => {
    expect(["Ctrl+ArrowLeft", "KeyR", "Escape", "Ctrl+Shift+Digit1", "F2", "Numpad4"].map((c) => hotkeyName(c, false))).toEqual(["Ctrl+←", "R", "Esc", "Ctrl+Shift+1", "F2", "Num 4"]);
    expect(hotkeyName("Ctrl+KeyZ", true)).toBe("⌘+Z");
  });
});

describe("which keys may be chosen", () => {
  it("every default is allowed and belongs to one action", () => {
    for (const scope of HOTKEY_SCOPES) {
      const combos = hotkeyActions(scope).map((a) => hotkeyOf(scope, a));
      expect(new Set(combos).size).toBe(combos.length);
      expect(hotkeyActions(scope).filter((a) => keysRefused(scope, a, hotkeyOf(scope, a)))).toEqual([]);
    }
  });

  it("no typing key in the practice without Ctrl, also with Shift, Alt or AltGr", () => {
    for (const key of ["KeyA", "Digit1", "Space", "Semicolon", "BracketLeft", "IntlBackslash", "Numpad4", "NumpadDecimal", "Backspace", ","])
      for (const mods of ["", "Shift+", "Alt+", "Ctrl+Alt+"]) expect([mods + key, keysRefused("practice", "restart", mods + key)]).toEqual([mods + key, "typing"]);
    expect(["F2", "Shift+F2", "Ctrl+KeyJ", "Ctrl+Shift+KeyE", "Tab", "Home"].map((c) => keysRefused("practice", "restart", c))).toEqual([null, null, null, null, null, null]);
    expect(keysRefused("world", "rotate", "KeyQ")).toBeNull();
  });

  it("Enter is free in the practice: no text has a line break", () => {
    for (const action of hotkeyActions("practice")) expect(keysRefused("practice", action, "Enter")).toBeNull();
    expect(setHotkey("practice", "newText", "Enter")).toBeNull();
    expect(hotkeyAction("practice", press("Enter", "Enter"))).toBe("newText");
    expect(hotkeyAction("practice", press("Enter", "NumpadEnter"))).toBe("newText");
    expect(parseHotkeys('{"practice":{"newText":"Enter"}}').practice).toEqual({ newText: "Enter" });
  });

  it("nothing the browser needs, and Esc only where it is the default", () => {
    for (const c of ["Ctrl+KeyW", "Ctrl+Shift+KeyT", "F5", "Alt+ArrowLeft", "Ctrl+Digit1", "Escape"]) expect([c, keysRefused("practice", "restart", c)]).toEqual([c, "reserved"]);
    for (const c of ["Enter", "Space", "Tab"]) expect(keysRefused("world", "build", c)).toBe("reserved");
    expect(keysRefused("practice", "pause", "Escape")).toBeNull();
  });
});

describe("the menu", () => {
  it("opens its pages with Alt and a letter, in every alphabet; AltGr only types", () => {
    expect(hotkeyAction("menu", press("w", "KeyW", { alt: true }))).toBe("world");
    expect(hotkeyAction("menu", press("\u0437", "KeyP", { alt: true }))).toBe("practice");
    // a Mac types a mark with Option
    expect(hotkeyAction("menu", press("\u2020", "KeyT", { alt: true }))).toBe("test");
    expect(hotkeyAction("menu", press("w", "KeyW"))).toBeUndefined();
    expect(hotkeyAction("menu", press("w", "KeyW", { ctrl: true, alt: true }))).toBeUndefined();
  });

  it("takes no key that types or moves on a page, nor the ones of the browser", () => {
    expect(["KeyQ", "Shift+KeyQ", "Ctrl+Alt+KeyQ", "Space"].map((c) => keysRefused("menu", "top", c))).toEqual(["typing", "typing", "typing", "typing"]);
    expect(["Alt+KeyD", "Alt+KeyF", "Enter", "PageDown", "ArrowUp", "Escape", "Ctrl+KeyT"].map((c) => keysRefused("menu", "top", c))).toEqual(Array(7).fill("reserved"));
    expect(["Alt+Digit5", "Ctrl+KeyJ", "F2", "Alt+Shift+KeyQ"].map((c) => keysRefused("menu", "top", c))).toEqual([null, null, null, null]);
  });

  it("shares no keys with the practice or the world", () => {
    expect(setHotkey("world", "build", "Alt+KeyW")).toEqual({ why: "taken", scope: "menu", by: "world" });
    expect(setHotkey("menu", "top", "Ctrl+KeyZ")).toEqual({ why: "taken", scope: "world", by: "undo" });
    expect(setHotkey("menu", "world", "F2")).toBeNull();
    expect(hotkeyAction("menu", press("F2", "F2"))).toBe("world");
    expect(setHotkey("world", "build", "Alt+KeyW")).toBeNull();
  });
});

describe("the choice", () => {
  it("replaces the default until it is restored", () => {
    expect(setHotkey("practice", "keyboard", "F2")).toBeNull();
    expect(hotkeyAction("practice", press("F2", "F2"))).toBe("keyboard");
    expect(hotkeyAction("practice", press("ArrowDown", "ArrowDown", { ctrl: true }))).toBeUndefined();
    resetHotkeys();
    expect(hotkeyAction("practice", press("ArrowDown", "ArrowDown", { ctrl: true }))).toBe("keyboard");
  });

  it("refuses the keys of another action of the same place, not of the other one", () => {
    expect(setHotkey("world", "build", "KeyX")).toEqual({ why: "taken", scope: "world", by: "destroy" });
    expect(hotkeyOf("world", "build")).toBe("KeyB");
    expect(setHotkey("practice", "restart", "Ctrl+ArrowLeft")).toBeNull();
    expect(setHotkey("world", "up", "Ctrl+ArrowLeft")).toBeNull();
  });

  it("the keys of the world work with Shift held (it only moves the target), the ones of the practice do not", () => {
    expect(hotkeyAction("world", press("B", "KeyB", { shift: true }))).toBe("build");
    // Ctrl+Shift+Z is "redo" elsewhere: it must not undo one more change
    expect(hotkeyAction("world", press("z", "KeyZ", { ctrl: true }))).toBe("undo");
    expect(hotkeyAction("world", press("Z", "KeyZ", { ctrl: true, shift: true }))).toBeUndefined();
    expect(hotkeyAction("practice", press("ArrowLeft", "ArrowLeft", { ctrl: true, shift: true }))).toBeUndefined();
  });

  it("a stored choice is checked again", () => {
    expect(parseHotkeys('{"practice":{"restart":"KeyA","newText":"F4","x":"F6"},"world":{"build":5,"rotate":"KeyQ"}}')).toEqual({ menu: {}, practice: { newText: "F4" }, world: { rotate: "KeyQ" } });
    expect(parseHotkeys("{")).toEqual({ menu: {}, practice: {}, world: {} });
    expect(parseHotkeys(null)).toEqual({ menu: {}, practice: {}, world: {} });
  });
});
