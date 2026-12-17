/**
 * Regenerates apps/web/src/components/keyboardLetterLayouts.ts from the upstream per-key layout tables 
 * Usage: node scripts/keyboard-layouts.mjs <folder of the upstream layout tables> apps/web/src/components/keyboardLetterLayouts.ts <upstream commit>
 *        <xkeyboard-config symbols/ru file> <xkeyboard-config commit>
 */
import { readFileSync, writeFileSync } from "node:fs";
const [KB, OUT, SHA, XKB_RU, XKB_SHA] = process.argv.slice(2);
const SPACING = { 0x300: "`", 0x301: "\u00b4", 0x302: "^", 0x303: "~", 0x308: "\u00a8" };
const ALPHABET = { en: "abcdefghijklmnopqrstuvwxyz", ru: "абвгдежзийклмнопрстуфхцчшщъыьэюя", es: "abcdefghijklmnñopqrstuvwxyz" };
const ACCENTED = { es: "áéíóúü" };
/** the Russian keysyms of xkeyboard-config, and the punctuation the layouts use; anything else is left out */
const CYRILLIC = { a: "а", be: "б", ve: "в", ghe: "г", de: "д", ie: "е", io: "ё", zhe: "ж", ze: "з", i: "и", shorti: "й", ka: "к", el: "л", em: "м", en: "н", o: "о", pe: "п", er: "р", es: "с", te: "т", u: "у", ef: "ф", ha: "х", tse: "ц", che: "ч", sha: "ш", shcha: "щ", hardsign: "ъ", yeru: "ы", softsign: "ь", e: "э", yu: "ю", ya: "я" };
const KEYSYMS = { exclam: "!", at: "@", numbersign: "#", dollar: "$", percent: "%", asciicircum: "^", ampersand: "&", asterisk: "*", parenleft: "(", parenright: ")", minus: "-", underscore: "_", equal: "=", plus: "+", bracketleft: "[", bracketright: "]", braceleft: "{", braceright: "}", semicolon: ";", colon: ":", apostrophe: "'", quotedbl: '"', grave: "`", asciitilde: "~", backslash: "\\", bar: "|", comma: ",", less: "<", period: ".", greater: ">", slash: "/", question: "?", numerosign: "\u2116" };
function keysym(name) {
  if (/^[0-9]$/.test(name)) return name;
  const cyr = /^Cyrillic_(\w+)$/.exec(name);
  if (cyr) { const low = CYRILLIC[cyr[1].toLowerCase()]; return low && (cyr[1] === cyr[1].toLowerCase() ? low : low.toUpperCase()); }
  const u = /^U([0-9A-Fa-f]{4,5})$/.exec(name);
  if (u) { const c = String.fromCodePoint(parseInt(u[1], 16)); return /\p{L}|\p{P}|\p{S}/u.test(c) ? c : undefined; }
  return KEYSYMS[name];
}
const XKB_KEYS = { TLDE: "Backquote", AE01: "Digit1", AE02: "Digit2", AE03: "Digit3", AE04: "Digit4", AE05: "Digit5", AE06: "Digit6", AE07: "Digit7", AE08: "Digit8", AE09: "Digit9", AE10: "Digit0", AE11: "Minus", AE12: "Equal", AD11: "BracketLeft", AD12: "BracketRight", BKSL: "Backslash", AC10: "Semicolon", AC11: "Quote", LSGT: "IntlBackslash", AB08: "Comma", AB09: "Period", AB10: "Slash", LatQ: "KeyQ", LatW: "KeyW", LatY: "KeyY", LatA: "KeyA", LatZ: "KeyZ" };
"QWERTYUIOP".split("").forEach((c, i) => (XKB_KEYS["AD" + String(i + 1).padStart(2, "0")] = "Key" + c));
"ASDFGHJKL".split("").forEach((c, i) => (XKB_KEYS["AC" + String(i + 1).padStart(2, "0")] = "Key" + c));
"ZXCVBNM".split("").forEach((c, i) => (XKB_KEYS["AB" + String(i + 1).padStart(2, "0")] = "Key" + c));
/** one xkb_symbols block of a symbols file, as the same per-key table; a block that includes another one is not supported */
function parseXkb(file, block) {
  const t = readFileSync(file, "utf8");
  const start = t.indexOf(`xkb_symbols "${block}"`);
  if (start < 0) throw new Error("no xkb block " + block);
  const body = t.slice(start, t.indexOf("\n};", start));
  if (/include "ru\(/.test(body)) throw new Error("xkb block includes another layout: " + block);
  const d = {};
  for (const m of body.matchAll(/key <(\w+)>\s*\{\s*\[([^\]]*)\]/g)) {
    const id = XKB_KEYS[m[1]];
    if (!id) continue;
    d[id] = m[2].split(",").map((x) => keysym(x.trim()));
  }
  return d;
}
function parse(file) {
  if (typeof file === "object") return file;
  const t = readFileSync(`${KB}/${file}.ts`, "utf8").replace(/\/\*.*?\*\//g, "");
  const d = {};
  for (const m of t.matchAll(/^\s*(\w+): \[(.*)\],?$/gm))
    d[m[1]] = [...m[2].matchAll(/\{\s*dead:\s*0x([0-9a-f]+)\s*\}|0x([0-9a-f]+)/gi)].map((x) => (x[1] ? { dead: SPACING[parseInt(x[1], 16)] } : String.fromCodePoint(parseInt(x[2], 16))));
  return d;
}
const ch = (v) => (typeof v === "string" ? v : v?.dead);
function row(d, ids) {
  const out = ids.map((id) => ch(d[id]?.[0]));
  while (out.length && out[out.length - 1] === undefined) out.pop();
  if (out.includes(undefined)) throw new Error("a key missing inside a row: " + ids[out.indexOf(undefined)]);
  return out.join("");
}
const K = (s) => s.split("").map((c) => "Key" + c);
const DIGITS = ["Backquote", ..."1234567890".split("").map((c) => "Digit" + c), "Minus", "Equal"];
function rowsOf(d, iso) {
  const backslash = ch(d.Backslash?.[0]);
  const rows = iso
    ? { digits: row(d, DIGITS), top: row(d, [...K("QWERTYUIOP"), "BracketLeft", "BracketRight"]), home: row(d, [...K("ASDFGHJKL"), "Semicolon", "Quote", "Backslash"]), bottom: row(d, ["IntlBackslash", ...K("ZXCVBNM"), "Comma", "Period", "Slash"]) }
    : { digits: row(d, DIGITS), top: row(d, [...K("QWERTYUIOP"), "BracketLeft", "BracketRight"]), home: row(d, [...K("ASDFGHJKL"), "Semicolon", "Quote"]), bottom: row(d, [...K("ZXCVBNM"), "Comma", "Period", "Slash"]) };
  // a character both in the 3x10 letter block and on an edge key past it (Sturdy's Z): the edge copy goes when it closes its row
  const start = (k) => (iso && k === "bottom" ? 1 : 0);
  const main = new Set(["top", "home", "bottom"].flatMap((k) => [...rows[k]].slice(start(k), start(k) + 10)));
  for (const k of ["top", "home", "bottom"]) {
    const chars = [...rows[k]];
    while (chars.length > start(k) + 10 && main.has(chars[chars.length - 1])) chars.pop();
    rows[k] = chars.join("");
  }
  // the key right of the top row (backslash on QWERTY) carries something else on a few layouts
  if (!iso && backslash && backslash !== "\\" && !main.has(backslash)) rows.backslash = backslash;
  return rows;
}
function extras(d, rows, iso) {
  const base = new Set(Object.values(rows).join(""));
  // the plain backslash key of a flat board is drawn even when the rows do not list it
  if (!iso && !rows.backslash) base.add("\\");
  const shifted = {}, altGraph = {}, altGraphShifted = {};
  for (const [id, a] of Object.entries(d)) {
    if (id === "Space" || (id === "IntlBackslash" && !iso) || !base.has(ch(a[0]))) continue;
    const b = ch(a[0]);
    if (typeof a[1] === "string" && a[1] !== b.toUpperCase() && a[1] !== b && !base.has(a[1]) && !(a[1] in shifted)) shifted[a[1]] = b;
    if (typeof a[2] === "string" && !base.has(a[2]) && !(a[2] in shifted) && !(a[2] in altGraph)) altGraph[a[2]] = b;
    if (typeof a[3] === "string" && !base.has(a[3]) && !(a[3] in shifted) && !(a[3] in altGraphShifted)) altGraphShifted[a[3]] = b;
  }
  return { shifted, altGraph, altGraphShifted };
}
const obj = (o) => "{ " + Object.entries(o).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(", ") + " }";
const R = (r) => `{ digits: ${JSON.stringify(r.digits)}, top: ${JSON.stringify(r.top)}, home: ${JSON.stringify(r.home)}, bottom: ${JSON.stringify(r.bottom)}${r.backslash ? `, backslash: ${JSON.stringify(r.backslash)}` : ""} }`;
const skipped = [];
let body = "";
function emit(lang, id, name, group, file, opts = {}) {
  try {
    const iso = !!opts.iso;
    const d = parse(file);
    const rows = rowsOf(d, iso);
    const ex = extras(d, rows, iso);
    const flat = opts.flatFile ? rowsOf(parse(opts.flatFile), false) : null;
    for (const r of [rows, flat].filter(Boolean)) {
      const all = Object.values(r).join("") + Object.keys(ex.altGraph).join("") + Object.keys(ex.shifted).join("");
      const missing = [...ALPHABET[lang]].filter((c) => !all.includes(c));
      if (missing.length) throw new Error("letters not on the main block: " + missing.join(""));
    }
    let s = `  ${JSON.stringify(id)}: { lang: ${JSON.stringify(lang)}, name: ${JSON.stringify(name)}, group: ${JSON.stringify(group)}${iso ? ", iso: true" : ""}, rows: ${R(rows)}`;
    if (flat) s += `, flatRows: ${R(flat)}`;
    s += `, home: ${JSON.stringify([ch(d.KeyF[0]), ch(d.KeyJ[0])])}`;
    if (Object.keys(ex.shifted).length) s += `, shifted: ${obj(ex.shifted)}`;
    if (Object.keys(ex.altGraph).length) s += `, altGraph: ${obj(ex.altGraph)}`;
    if (Object.keys(ex.altGraphShifted).length) s += `, altGraphShifted: ${obj(ex.altGraphShifted)}`;
    if (opts.angle) s += `, angle: true`;
    body += s + " },\n";
  } catch (e) { skipped.push(`${id}: ${e.message}`); }
}
// popular: the alternative layouts with a real user base; more: enthusiast designs
emit("en", "uk", "English (UK)", "popular", "en_uk", { iso: true });
emit("en", "dvorak", "Dvorak", "popular", "en_dvorak");
emit("en", "colemak", "Colemak", "popular", "en_colemak");
emit("en", "colemak-dh", "Colemak-DH", "popular", "en_colemak_dh_ansi", { flatFile: "en_colemak_dh_matrix", angle: true });
emit("en", "workman", "Workman", "popular", "en_workman");
emit("en", "dvorak-prog", "Dvorak (Programmers)", "more", "en_dvorak_prog");
emit("en", "norman", "Norman", "more", "en_norman");
emit("en", "canary", "Canary", "more", "en_canary", { flatFile: "en_canary_matrix" });
emit("en", "graphite", "Graphite", "more", "en_graphite");
emit("en", "graphite-angle-kp", "Graphite Angle KP", "more", "en_graphite_angle_kp");
emit("en", "gallium", "Gallium", "more", "en_gallium", { flatFile: "en_gallium_matrix" });
emit("en", "gallium-nl", "Gallium-NL", "more", "en_gallium_nl");
emit("en", "sturdy", "Sturdy", "more", "en_sturdy");
emit("en", "engram", "Engram", "more", "en_engram");
emit("en", "nerps", "Nerps", "more", "en_nerps", { flatFile: "en_nerps_matrix" });
emit("en", "hands-down-neu", "Hands Down Neu", "more", "en_hands_down_neu");
emit("en", "hands-down-promethium", "Hands Down Promethium", "more", "en_hands_down_promethium");
emit("en", "enthium", "Enthium", "more", "en_enthium_v14");
emit("en", "night", "Night", "more", "en_night_matrix");
emit("en", "mtgap", "MTGAP", "more", "en_mtgap");
emit("en", "aptv3", "APTv3", "more", "en_aptv3");
emit("en", "focal", "Focal", "more", "en_focal");
emit("ru", "statica", "Statica 3x5", "more", "ru_statica_3x5");
emit("ru", "phonetic", "Phonetic (YaWERTY)", "popular", parseXkb(XKB_RU, "phonetic"));
emit("ru", "diktor", "Diktor", "more", parseXkb(XKB_RU, "diktor"));
emit("ru", "rulemak", "Rulemak", "more", parseXkb(XKB_RU, "rulemak"));
emit("es", "latam", "Latin American", "popular", "es_mx", { iso: true });
emit("es", "es-dvorak", "Dvorak", "more", "es_dvorak", { iso: true });
emit("es", "latam-dvorak", "Dvorak (Latin American)", "more", "es_latam_dvorak", { iso: true });
const out = `/**
 * Alternative letter layouts for the on-screen keyboard. Generated by scripts/keyboard-layouts.mjs, do not edit by hand.
 * Each layout is flattened from upstream per-key tables (commit ${SHA}) or, for the Phonetic, Diktor and Rulemak Russian layouts, from
 * xkeyboard-config's symbols/ru (commit ${XKB_SHA}) into the four rows the keyboard drawing uses; sources and licences are in
 * THIRD_PARTY_NOTICES.md.
 * A layout only changes the drawing and the finger hints; the lessons, the progress and the statistics do not depend on it.
 */
export interface LetterRows { digits: string; top: string; home: string; bottom: string; backslash?: string }
export interface LetterLayout {
  lang: "en" | "ru" | "es";
  /** the layout's own name, a proper noun; the settings translate it under settings.layout_<id> */
  name: string;
  /** popular: an alternative with a real user base; more: an enthusiast design */
  group: "popular" | "more";
  /** the layout is an ISO one (an extra key left of Z and one left of Enter); every layout is drawn on every shape */
  iso?: true;
  rows: LetterRows;
  /** the rows on a flat (matrix or split) board, when they differ from the staggered ones */
  flatRows?: LetterRows;
  /** the keys with the tactile bumps (the ones QWERTY has under F and J) */
  home: readonly [string, string];
  /** a character typed with Shift: the key it is on */
  shifted?: Readonly<Record<string, string>>;
  /** a character typed with AltGr (third level) and with AltGr and Shift (fourth level): the key it is on */
  altGraph?: Readonly<Record<string, string>>;
  altGraphShifted?: Readonly<Record<string, string>>;
  /** the angle mod: the bottom-left keys shifted one finger over on a staggered board */
  angle?: true;
}
export const LETTER_LAYOUTS: Readonly<Record<string, LetterLayout>> = {
${body}};
`;
writeFileSync(OUT, out);
// layouts known to be left out (letters on thumb keys); any other skip is an error
const EXPECTED_SKIPS = ["hands-down-promethium", "enthium", "night"];
console.log("skipped:\n" + skipped.join("\n"));
const surprise = skipped.filter((line) => !EXPECTED_SKIPS.includes(line.split(":")[0]));
if (surprise.length) { console.error("unexpected skips:\n" + surprise.join("\n")); process.exit(1); }
