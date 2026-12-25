/**
 * Writes apps/web/src/components/keyboardLetterLayouts.ts: the alternative letter layouts of the on-screen keyboard.
 *
 * Run: node scripts/keyboard-layouts.mjs <folder>
 * The folder holds the symbols files of xkeyboard-config at the revision XKB_REVISION, named xkb-us, xkb-gb, xkb-latin, xkb-es, xkb-latam
 * and xkb-ru, each from https://gitlab.freedesktop.org/xkeyboard-config/xkeyboard-config/-/raw/<revision>/symbols/<name>
 *
 * Layouts of the system come from those files. The others are written here by hand from what their authors publish (`source`, read on
 * 2026-12-25). An author mostly places only the 3x10 letter block; the keys past it and the Shift pairs then follow US QWERTY, or are our
 * own choice where a comment says so. Sources and licences are also listed in THIRD_PARTY_NOTICES.md.
 */
import { readFileSync, writeFileSync } from "node:fs";

const XKB_REVISION = "f4d3ed8bb830e4b695408fe1df5b3cb038b97926";
const OUT = new URL("../apps/web/src/components/keyboardLetterLayouts.ts", import.meta.url);
const folder = process.argv[2];
if (!folder) throw new Error("usage: node scripts/keyboard-layouts.mjs <folder with the xkb-* files>");

const ALPHABET = { en: "abcdefghijklmnopqrstuvwxyz", ru: "абвгдежзийклмнопрстуфхцчшщъыьэюя", es: "abcdefghijklmnñopqrstuvwxyz" };
/** what Shift gives on US QWERTY */
const US_SHIFT = Object.fromEntries([..."`1234567890-=[]\\;',./"].map((key, i) => [key, "~!@#$%^&*()_+{}|:\"<>?"[i]]));

// ---- xkeyboard-config ----

/** the drawn rows by the key names of xkb; <BKSL> is right of the top row on ANSI and left of Enter on ISO, <LSGT> is the extra ISO key */
const numbered = (row, count) => Array.from({ length: count }, (_, i) => row + String(i + 1).padStart(2, "0"));
const XKB_ROWS = { digits: ["TLDE", ...numbered("AE", 12)], top: numbered("AD", 12), home: numbered("AC", 11), bottom: numbered("AB", 10) };
/** the phonetic layouts name a letter key by its QWERTY letter: <LatQ> is <AD01> */
const LATIN_KEYS = Object.fromEntries([["AD", "QWERTYUIOP"], ["AC", "ASDFGHJKL"], ["AB", "ZXCVBNM"]].flatMap(([row, letters]) => numbered(row, letters.length).map((name, i) => [`Lat${letters[i]}`, name])));
const CYRILLIC = {
  a: "а", be: "б", ve: "в", ghe: "г", de: "д", ie: "е", io: "ё", zhe: "ж", ze: "з", i: "и", shorti: "й", ka: "к", el: "л", em: "м", en: "н", o: "о", pe: "п",
  er: "р", es: "с", te: "т", u: "у", ef: "ф", ha: "х", tse: "ц", che: "ч", sha: "ш", shcha: "щ", hardsign: "ъ", yeru: "ы", softsign: "ь", e: "э", yu: "ю", ya: "я",
};
/** the named characters the keyboard needs, a dead key as its accent alone; any other name is left out */
const NAMED = {
  exclam: "!", at: "@", numbersign: "#", dollar: "$", percent: "%", asciicircum: "^", ampersand: "&", asterisk: "*", parenleft: "(", parenright: ")", minus: "-",
  underscore: "_", equal: "=", plus: "+", bracketleft: "[", bracketright: "]", braceleft: "{", braceright: "}", semicolon: ";", colon: ":", apostrophe: "'",
  quotedbl: '"', grave: "`", asciitilde: "~", backslash: "\\", bar: "|", comma: ",", less: "<", period: ".", greater: ">", slash: "/", question: "?",
  numerosign: "№", EuroSign: "€", sterling: "£", notsign: "¬", brokenbar: "¦", periodcentered: "·", degree: "°", masculine: "º", ordfeminine: "ª",
  exclamdown: "¡", questiondown: "¿", ntilde: "ñ", Ntilde: "Ñ", ccedilla: "ç", Ccedilla: "Ç",
  dead_grave: "`", dead_acute: "´", dead_circumflex: "^", dead_tilde: "~", dead_diaeresis: "¨",
};
function character(keysym) {
  if (/^[0-9A-Za-z]$/.test(keysym)) return keysym;
  const cyrillic = /^Cyrillic_(\w+)$/.exec(keysym)?.[1];
  if (cyrillic) {
    const lower = CYRILLIC[cyrillic.toLowerCase()];
    return cyrillic === cyrillic.toLowerCase() ? lower : lower?.toUpperCase();
  }
  const code = /^U([0-9A-F]{4,5})$/i.exec(keysym)?.[1];
  const char = code && String.fromCodePoint(parseInt(code, 16));
  return char ? (/[\p{L}\p{P}\p{S}]/u.test(char) ? char : undefined) : NAMED[keysym];
}
/** the keys of one variant, its includes first: xkb key name -> the characters of its levels (plain, Shift, AltGr, AltGr and Shift) */
function xkbKeys(file, variant = "basic") {
  const text = readFileSync(`${folder}/xkb-${file}`, "utf8").replace(/\/\/.*/g, "");
  const start = text.indexOf(`xkb_symbols "${variant}"`);
  if (start < 0) throw new Error(`no variant ${variant} in ${file}`);
  const keys = {};
  for (const [, included, block, key, levels] of text.slice(start, text.indexOf("\n};", start)).matchAll(/include "(\w+)(?:\(([\w-]+)\))?"|key <(\w+)>\s*\{\s*\[([^\]]*)\]/g)) {
    if (key) keys[LATIN_KEYS[key] ?? key] = levels.split(",").map((level) => character(level.trim()));
    // the other includes only choose modifier keys
    else if (["us", "latin", "ru"].includes(included)) Object.assign(keys, xkbKeys(included, block));
  }
  return keys;
}
/** the characters worth a hint under AltGr: ASCII marks, a few common ones, and what the Russian layouts keep there */
const ON_ALTGR = /^(?:[!-/:-@[-`{-~€¬¦·№₴₽ʼ]|\p{Script=Cyrillic})$/u;
/** a character on several AltGr keys gets the first of them, unless `prefer` names another one that has it too */
function fromXkb(file, variant, { iso = false, prefer = {} } = {}) {
  const keys = xkbKeys(file, variant);
  const places = iso ? { ...XKB_ROWS, home: [...XKB_ROWS.home, "BKSL"], bottom: ["LSGT", ...XKB_ROWS.bottom] } : XKB_ROWS;
  const rows = Object.fromEntries(Object.entries(places).map(([row, names]) => [row, names.map((name) => {
    if (!keys[name]?.[0]) throw new Error(`${file}(${variant}): no character on <${name}>`);
    return keys[name][0];
  }).join("")]));
  const backslash = iso ? undefined : keys.BKSL[0];
  if (backslash && backslash !== "\\" && !Object.values(rows).join("").includes(backslash)) rows.backslash = backslash;
  const drawnKeys = [...Object.values(places).flat(), ...(iso ? [] : ["BKSL"])].map((name) => keys[name]);
  const base = new Set(drawnKeys.map(([plain]) => plain));
  const shifted = {}, altGraph = {}, altGraphShifted = {};
  for (const [plain, shift] of drawnKeys) if (shift && shift !== plain.toUpperCase() && !base.has(shift)) shifted[shift] ??= plain;
  const under = (level, into) => {
    for (const key of drawnKeys) {
      const char = key[level];
      if (!char || !ON_ALTGR.test(char) || base.has(char) || char in shifted || (into !== altGraph && char in altGraph)) continue;
      if (!(char in into) || prefer[char] === key[0]) into[char] = key[0];
    }
  };
  under(2, altGraph);
  under(3, altGraphShifted);
  return { rows, shifted, altGraph, altGraphShifted, home: [keys.AC04[0], keys.AC07[0]] };
}

/** the UK layout of Windows also has the vowels with an acute under AltGr (KBDUK, Microsoft's page of the layout); xkeyboard-config leaves them out */
function withAcutes(layout) {
  const pairs = [["á", "a"], ["é", "e"], ["í", "i"], ["ó", "o"], ["ú", "u"]];
  return {
    ...layout,
    altGraph: { ...layout.altGraph, ...Object.fromEntries(pairs) },
    altGraphShifted: { ...layout.altGraphShifted, ...Object.fromEntries(pairs.map(([vowel, key]) => [vowel.toUpperCase(), key])) },
  };
}

// ---- from the authors ----

const US_DIGITS = "`1234567890-=";
/** rows typed in by hand; Shift pairs that are not those of US QWERTY are given as character: key */
function byHand({ digits = US_DIGITS, top, home, bottom, backslash }, shift = {}, altGraph = {}) {
  const rows = { digits, top, home, bottom, ...(backslash && { backslash }) };
  const all = [...digits, ...top, ...(backslash ?? "\\"), ...home, ...bottom];
  const own = new Set(Object.values(shift));
  const shifted = { ...shift };
  for (const key of all) {
    const mark = US_SHIFT[key];
    if (mark && !own.has(key) && !all.includes(mark)) shifted[mark] ??= key;
  }
  const altGraphShifted = Object.fromEntries(Object.entries(altGraph).map(([char, key]) => [char.toUpperCase(), key]));
  return { rows, shifted, altGraph, altGraphShifted, home: [home[3], home[6]] };
}

// popular: an alternative with a real user base; more: an enthusiast design. `flat`: the rows on a flat board, when they differ.
const LAYOUTS = [
  { id: "uk", lang: "en", name: "English (UK)", group: "popular", iso: true, ...withAcutes(fromXkb("gb", "basic", { iso: true })) },
  { id: "dvorak", lang: "en", name: "Dvorak", group: "popular", ...fromXkb("us", "dvorak") },
  { id: "colemak", lang: "en", name: "Colemak", group: "popular", ...fromXkb("us", "colemak") },
  { id: "colemak-dh", lang: "en", name: "Colemak-DH", group: "popular", ...fromXkb("us", "colemak_dh"), flat: fromXkb("us", "colemak_dh_ortho").rows, angle: true },
  { id: "workman", lang: "en", name: "Workman", group: "popular", ...fromXkb("us", "workman") },
  { id: "dvorak-prog", lang: "en", name: "Dvorak (Programmers)", group: "more", ...fromXkb("us", "dvp") },
  { id: "norman", lang: "en", name: "Norman", group: "more", ...fromXkb("us", "norman") },
  {
    // the author leaves the place of ; [ ] open on a flat board
    id: "canary", lang: "en", name: "Canary", group: "more", source: "Apsu and others, https://github.com/Apsu/Canary (MIT)", angle: true,
    ...byHand({ top: "wlypkzxou;[]", home: "crstbfneia'", bottom: "jvdgqmh/,." }),
    flat: { digits: US_DIGITS, top: "wlypbzfou'[]", home: "crstgmneia;", bottom: "qjvdkxh/,." },
  },
  {
    id: "graphite", lang: "en", name: "Graphite", group: "more", source: "rdavison, https://github.com/rdavison/graphite-layout (MIT)",
    ...byHand({ digits: "`1234567890[]", top: "bldwz'fouj;=", home: "nrtsgyhaei,", bottom: "qxmcvkp.-/" }, { _: "'", "?": ",", '"': "-", "<": "/" }),
  },
  {
    // Rowstag, and Colstag on a flat board
    id: "gallium", lang: "en", name: "Gallium", group: "more", source: "GalileoBlues, https://github.com/GalileoBlues/Gallium (no licence stated)",
    ...byHand({ top: "bldcvjfou,[]", home: "nrtsgyhaei/", bottom: "xqmwzkp';." }),
    flat: { digits: US_DIGITS, top: "bldcvjyou,[]", home: "nrtsgphaei/", bottom: "xqmwzkf';." },
  },
  {
    id: "gallium-nl", lang: "en", name: "Gallium-NL", group: "more", source: "Ririshi, https://gist.github.com/Ririshi/32a0b11b96ba07a224dcfe90f1da9a93 (no licence stated)",
    ...byHand({ top: "bldcvypuo,[]", home: "nrtswfheai/", bottom: "xqmgjzk';." }),
  },
  {
    // the author places only the letter block; round it the keys of US QWERTY, with / on the key the apostrophe left
    id: "sturdy", lang: "en", name: "Sturdy", group: "more", source: "Oxey, https://oxey.dev/layouts/sturdy (no licence stated)",
    ...byHand({ top: "vmlcpqfouj[]", home: "strdy.naei/", bottom: "zkxgwbh';," }),
  },
  {
    // version 2.0; the author's newer Engram-en (2025) is another arrangement
    id: "engram", lang: "en", name: "Engram", group: "more", source: "Arno Klein, https://github.com/binarybottle/engram-2021 (MIT)",
    ...byHand({ digits: "[1234567890]/", top: "byou'\"ldwvz#", home: "ciea,.htsnq", bottom: "gxjk-?rmfp", backslash: "@" }, {
      "|": "1", "=": "2", "~": "3", "+": "4", "<": "5", ">": "6", "^": "7", "&": "8", "%": "9", "*": "0", "\\": "/", "(": "'", ")": '"', $: "#", "`": "@", ";": ",", ":": ".", "!": "?",
    }),
  },
  {
    // the rows of the picture "Nerps made by Smudge" in the Gallium repository, as they are on a flat board; with the angle mod on a staggered one
    id: "nerps", lang: "en", name: "Nerps", group: "more", source: "Smudge, picture in https://github.com/GalileoBlues/Gallium (no licence stated)", angle: true,
    ...byHand({ top: "xldpvzkou;[]", home: "nrtsgyheia/", bottom: "jmcwqbf',." }),
    flat: { digits: US_DIGITS, top: "xldpvzkou;[]", home: "nrtsgyheia/", bottom: "qjmcwbf',." },
  },
  {
    // the author places the letter block with j and z; [ ] after the digits and ; right of the top row are our choice: their own keys are taken
    id: "hands-down-neu", lang: "en", name: "Hands Down Neu", group: "more", source: "Alan Reiser, https://sites.google.com/alanreiser.com/handsdown/home/hands-down-neu (no licence stated)",
    ...byHand({ digits: "`1234567890[]", top: "wfmpv/.q\"'z", home: "rsntb,aeihj", bottom: "xcldg-uoyk", backslash: ";" }),
  },
  {
    // "optimized for the main 30 keys of a standard keyboard"
    id: "mtgap", lang: "en", name: "MTGAP", group: "more", source: "Michael Dickens, https://mathematicalmulticore.wordpress.com/the-keyboard-layout-project/ (no licence stated)",
    ...byHand({ top: "ypoujkdlcw[]", home: "inea,mhtsr'", bottom: "qz/.:bfgvx" }, { ";": ",", "<": "/", ">": ".", "?": ":" }),
  },
  {
    id: "aptv3", lang: "en", name: "APTv3", group: "more", source: "Apsu, https://github.com/Apsu/APT (CC0-1.0)",
    ...byHand({ top: "wgdfbqluoy[]", home: "rsthkjneai;", bottom: "xcmpvz,.'/" }),
  },
  {
    id: "focal", lang: "en", name: "Focal", group: "more", source: "Keyhabit, https://github.com/Keyhabit/Focal-keyboard-layout (no licence stated)",
    ...byHand({ top: "vlhgkqfouj[]", home: "srntbycaei/", bottom: "zxmdp'w.;," }),
  },
  {
    // the author gives the 3x5 blocks, the full stop beside them and the letters under AltGr; the digit row and , . after х are our choice
    id: "statica", lang: "ru", name: "Statica 3x5", group: "more", source: "ShyPsy, https://github.com/ShyPsy/statica-3x5 (no licence stated)",
    ...byHand({ digits: "\"1234567890-=", top: "ьуажюгбрлх,.", home: "иеокямтснз.", bottom: "фэыпйдвчшц" }, { "'": '"', "?": "7", ";": ",", ":": "." }, { ъ: "ь", ё: "е", щ: "ш" }),
  },
  { id: "phonetic", lang: "ru", name: "Phonetic (YaWERTY)", group: "popular", ...fromXkb("ru", "phonetic") },
  { id: "diktor", lang: "ru", name: "Diktor", group: "more", ...fromXkb("ru", "diktor") },
  { id: "rulemak", lang: "ru", name: "Rulemak", group: "more", ...fromXkb("ru", "rulemak") },
  { id: "latam", lang: "es", name: "Latin American", group: "popular", iso: true, ...fromXkb("latam", "basic", { iso: true, prefer: { "@": "q", "~": "+" } }) },
  { id: "es-dvorak", lang: "es", name: "Dvorak", group: "more", iso: true, ...fromXkb("es", "dvorak", { iso: true }) },
  { id: "latam-dvorak", lang: "es", name: "Dvorak (Latin American)", group: "more", iso: true, ...fromXkb("latam", "dvorak", { iso: true, prefer: { "¬": "6" } }) },
];

// ---- the file ----

const record = (map) => `{ ${Object.entries(map).map(([char, key]) => `${JSON.stringify(char)}: ${JSON.stringify(key)}`).join(", ")} }`;
const rowsText = (rows) => `{ ${["digits", "top", "home", "bottom", "backslash"].filter((row) => rows[row]).map((row) => `${row}: ${JSON.stringify(rows[row])}`).join(", ")} }`;
const lines = LAYOUTS.map((layout) => {
  for (const rows of [layout.rows, layout.flat].filter(Boolean)) {
    const chars = [...Object.values(rows), ...Object.keys(layout.shifted), ...Object.keys(layout.altGraph)].join("");
    const missing = [...ALPHABET[layout.lang]].filter((letter) => !chars.includes(letter));
    if (missing.length) throw new Error(`${layout.id}: no key for ${missing.join("")}`);
  }
  const fields = [
    `lang: ${JSON.stringify(layout.lang)}`, `name: ${JSON.stringify(layout.name)}`, `group: ${JSON.stringify(layout.group)}`,
    layout.iso && "iso: true", `rows: ${rowsText(layout.rows)}`, layout.flat && `flatRows: ${rowsText(layout.flat)}`, `home: ${JSON.stringify(layout.home)}`,
    ...["shifted", "altGraph", "altGraphShifted"].map((level) => Object.keys(layout[level]).length > 0 && `${level}: ${record(layout[level])}`),
    layout.angle && "angle: true",
  ];
  return `  ${JSON.stringify(layout.id)}: { ${fields.filter(Boolean).join(", ")} },\n`;
});
writeFileSync(OUT, `/**
 * Alternative letter layouts for the on-screen keyboard. Generated by scripts/keyboard-layouts.mjs, do not edit by hand.
 * The layouts of the system come from xkeyboard-config (revision ${XKB_REVISION}), the others from what their
 * authors publish; the sources are named in that script and in THIRD_PARTY_NOTICES.md.
 * A layout only changes the drawing and the finger hints; the lessons, the progress and the statistics do not depend on it.
 */
interface LetterRows { digits: string; top: string; home: string; bottom: string; backslash?: string }
interface LetterLayout {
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
  /** the layout is published with the angle mod: its staggered rows already have the bottom-left keys shifted, and the mod is on by default */
  angle?: true;
}
export const LETTER_LAYOUTS: Readonly<Record<string, LetterLayout>> = {
${lines.join("")}};
`);
console.log(`${lines.length} layouts written`);
