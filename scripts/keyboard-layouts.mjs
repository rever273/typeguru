/**
 * Writes apps/web/src/components/keyboardLetterLayouts.ts: the alternative letter layouts of the on-screen keyboard.
 *
 * Run: node scripts/keyboard-layouts.mjs <folder>
 * The folder holds the symbols files of xkeyboard-config at the revision XKB_REVISION, named xkb-us, xkb-gb, xkb-latin, xkb-es, xkb-latam,
 * xkb-ru, xkb-de, xkb-ch, xkb-fr, xkb-be, xkb-ca, xkb-br and xkb-pt, each from https://gitlab.freedesktop.org/xkeyboard-config/xkeyboard-config/-/raw/<revision>/symbols/<name>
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

const ALPHABET = { en: "abcdefghijklmnopqrstuvwxyz", ru: "абвгдежзийклмнопрстуфхцчшщъыьэюя", es: "abcdefghijklmnñopqrstuvwxyz", de: "abcdefghijklmnopqrstuvwxyzäöüß", fr: "abcdefghijklmnopqrstuvwxyzéèàç", pt: "abcdefghijklmnopqrstuvwxyzç" };
/** what Shift gives on US QWERTY */
const US_SHIFT = Object.fromEntries([..."`1234567890-=[]\\;',./"].map((key, i) => [key, "~!@#$%^&*()_+{}|:\"<>?"[i]]));

// ---- xkeyboard-config ----

/** the drawn rows by the key names of xkb; <BKSL> is right of the top row on ANSI and left of Enter on ISO, <LSGT> is the extra ISO key */
const numbered = (row, count) => Array.from({ length: count }, (_, i) => row + String(i + 1).padStart(2, "0"));
/** ABNT2 has one more key in the bottom row, left of the right Shift */
const ABNT_KEY = "AB11";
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
  dead_grave: "`", dead_acute: "´", dead_circumflex: "^", dead_tilde: "~", dead_diaeresis: "¨", dead_cedilla: "¸",
  acute: "´", twosuperior: "²", threesuperior: "³", section: "§", mu: "µ", guillemotleft: "«", guillemotright: "»",
  leftsinglequotemark: "‘", rightsinglequotemark: "’", minus_sign: "−",
  adiaeresis: "ä", odiaeresis: "ö", udiaeresis: "ü", ssharp: "ß", agrave: "à", egrave: "è", ugrave: "ù", eacute: "é", ecircumflex: "ê",
  Adiaeresis: "Ä", Odiaeresis: "Ö", Udiaeresis: "Ü", Agrave: "À", Egrave: "È", Ugrave: "Ù", Eacute: "É", Ecircumflex: "Ê",
};
/** the dead keys as the combining mark they put on the next letter */
const DEAD = { dead_grave: "\u0300", dead_acute: "\u0301", dead_circumflex: "\u0302", dead_tilde: "\u0303", dead_diaeresis: "\u0308", dead_cedilla: "\u0327" };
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
const FILES = new Set(["us", "latin", "ru", "de", "ch", "fr", "br"]);
/** the names of the characters on the keys of one variant, its includes first: xkb key name -> its levels (plain, Shift, AltGr, AltGr and Shift). NoSymbol keeps what an include gave */
function xkbNames(file, variant = "basic") {
  const text = readFileSync(`${folder}/xkb-${file}`, "utf8").replace(/\/\/.*/g, "");
  const start = text.indexOf(`xkb_symbols "${variant}"`);
  if (start < 0) throw new Error(`no variant ${variant} in ${file}`);
  const keys = {};
  for (const [, included, block, key, body] of text.slice(start, text.indexOf("\n};", start)).matchAll(/(?:include|augment|override)\s+"(\w+)(?:\(([\w-]+)\))?"|key\s*<(\w+)>\s*\{([^}]*)\}/g)) {
    if (key) {
      // a list of levels in brackets; "[Group1]" is only the name of a field
      const levels = [...body.matchAll(/\[([^\][]*)\]/g)].map((m) => m[1]).find((list) => !/^\s*group\s*\d\s*$/i.test(list));
      if (levels === undefined) continue;
      const name = LATIN_KEYS[key] ?? key;
      keys[name] = levels.split(",").map((level, i) => (level.trim() === "NoSymbol" ? keys[name]?.[i] ?? "" : level.trim()));
    // the other includes only choose modifier keys
    } else if (FILES.has(included)) Object.assign(keys, xkbNames(included, block));
  }
  return keys;
}
const xkbKeys = (file, variant) => Object.fromEntries(Object.entries(xkbNames(file, variant)).map(([key, levels]) => [key, levels.map(character)]));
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

/**
 * A layout with accents: like fromXkb, and the letters of `lang` (its accented ones too) on their level and the dead keys. A dead key does not type its
 * own accent as a character, so ^ may still be found under AltGr. `abnt`: the board has the extra key of Brazil. `own`: characters for keys that
 * type none (the Mod3 and Mod4 keys of Neo); `altGraph`: characters on AltGr of the space bar, which is not read from the file.
 */
function withAccents(lang, file, variant, { abnt = false, ansi = false, prefer = {}, own = {}, altGraph: extraAltGraph = {} } = {}) {
  const names = xkbNames(file, variant);
  const places = ansi ? XKB_ROWS : { ...XKB_ROWS, home: [...XKB_ROWS.home, "BKSL"], bottom: ["LSGT", ...XKB_ROWS.bottom, ...(abnt ? [ABNT_KEY] : [])] };
  const label = (key) => own[key] ?? character(names[key]?.[0] ?? "");
  const rows = Object.fromEntries(Object.entries(places).map(([row, keys]) => [row, keys.map((key) => label(key) ?? fail(`${file}(${variant}): no character on <${key}>`)).join("")]));
  const drawnKeys = [...Object.values(places).flat(), ...(ansi ? ["BKSL"] : [])];
  const letters = new Set(LETTERS[lang]);
  const typed = (name) => (name && !name.startsWith("dead_") ? character(name) : undefined);
  const plain = new Set(drawnKeys.map((key) => typed(names[key]?.[0])).filter(Boolean));
  const shifted = {}, altGraph = {}, altGraphShifted = {}, dead = {};
  for (const key of drawnKeys) {
    const char = typed(names[key]?.[1]);
    if (char && !plain.has(char) && char !== label(key).toUpperCase() && (!/\p{Lu}/u.test(char))) shifted[char] ??= label(key);
  }
  for (const [level, into] of [[2, altGraph], [3, altGraphShifted]]) for (const key of drawnKeys) {
    const char = typed(names[key]?.[level]);
    if (!char || !(ON_ALTGR.test(char) || letters.has(char)) || plain.has(char) || char in shifted || (into !== altGraph && char in altGraph)) continue;
    if (!(char in into) || prefer[char] === label(key)) into[char] = label(key);
  }
  for (const level of [0, 1, 2]) for (const key of drawnKeys) {
    const mark = DEAD[names[key]?.[level]];
    if (mark) dead[mark] ??= { key: label(key), shift: level === 1, ...(level === 2 && { altGraph: true }) };
  }
  Object.assign(altGraph, extraAltGraph);
  return { iso: !ansi, rows, shifted, altGraph, altGraphShifted, dead, home: [label("AC04"), label("AC07")] };
}
const fail = (message) => { throw new Error(message); };
/** every small letter a text of the language can have */
const LETTERS = { de: ALPHABET.de, fr: ALPHABET.fr + "êëâîïôûùüÿ", pt: ALPHABET.pt + "áàâãéêíóôõúü" };

/** the standard layout of a language, drawn when nothing else is chosen; those of English, Russian and Spanish are in keyboardGeometry.ts */
const STANDARD = {
  de: withAccents("de", "de", "basic"),
  // on Windows ~ and ` are dead keys (KBDFR), on Linux they are not
  fr: withDead(withAccents("fr", "fr", "azerty"), { "\u0303": { key: "é", shift: false, altGraph: true }, "\u0300": { key: "è", shift: false, altGraph: true } }),
  pt: withAccents("pt", "br", "abnt2", { abnt: true }),
};

function withDead(layout, dead) {
  return { ...layout, dead: { ...layout.dead, ...dead } };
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
  // no ß on the Swiss board: the Swiss write ss, so s stands for it
  { id: "de-ch", lang: "de", name: "Swiss German", group: "popular", ...withAccents("de", "ch", "de", { prefer: { "|": "7" } }), standIn: { ß: "s" } },
  { id: "de-us", lang: "de", name: "QWERTY with umlauts", group: "popular", ...withAccents("de", "de", "us", { ansi: true, prefer: { ß: "s" } }) },
  // the symbols of Neo and Bone are on a third level of their own, reached with Caps Lock or with the key left of Enter
  { id: "neo", lang: "de", name: "Neo 2", group: "more", ...withAccents("de", "de", "neo", { own: { BKSL: "③", LSGT: "④" } }), third: ["caps", "③"] },
  { id: "bone", lang: "de", name: "Bone", group: "more", ...withAccents("de", "de", "bone", { own: { BKSL: "③", LSGT: "④" } }), third: ["caps", "③"] },
  { id: "de-dvorak", lang: "de", name: "Dvorak (German)", group: "more", ...withAccents("de", "de", "dvorak") },
  { id: "fr-ca", lang: "fr", name: "French (Canada)", group: "popular", ...withAccents("fr", "ca", "fr") },
  // the keyboards of Apple differ: the marks of its French one are elsewhere, and in Canada it sells the CSA board, with è à ç ù on keys of their own
  { id: "fr-csa", lang: "fr", name: "French (Canada, CSA)", group: "popular", ...withAccents("fr", "ca", "multix") },
  { id: "fr-mac", lang: "fr", name: "AZERTY (Mac)", group: "popular", ...withAccents("fr", "fr", "mac") },
  { id: "fr-be", lang: "fr", name: "Belgian", group: "popular", ...withAccents("fr", "be", "basic", { prefer: { "{": "ç", "[": "^", "\\": "<" } }) },
  { id: "fr-ch", lang: "fr", name: "Swiss French", group: "popular", ...withAccents("fr", "ch", "fr", { prefer: { "|": "7" } }) },
  { id: "bepo", lang: "fr", name: "BÉPO", group: "popular", ...withAccents("fr", "fr", "bepo", { altGraph: { _: " " } }) },
  { id: "afnor", lang: "fr", name: "AZERTY AFNOR", group: "more", ...withAccents("fr", "fr", "afnor") },
  {
    // the dead keys of us(intl), on the keys as they are printed; ' and c give ç on Windows (Microsoft's page of the layout), which xkeyboard-config leaves to AltGr
    id: "us-intl", lang: "pt", name: "US International", group: "popular", ...byHand({ top: "qwertyuiop[]", home: "asdfghjkl;'", bottom: "zxcvbnm,./" }),
    dead: { "\u0301": { key: "'", shift: false }, "\u0327": { key: "'", shift: false }, "\u0308": { key: "'", shift: true }, "\u0300": { key: "`", shift: false }, "\u0303": { key: "`", shift: true }, "\u0302": { key: "6", shift: true } },
  },
  { id: "pt-pt", lang: "pt", name: "Portuguese (Portugal)", group: "popular", ...withAccents("pt", "pt", "basic") },
  { id: "br-nativo", lang: "pt", name: "BR-Nativo", group: "more", ...withAccents("pt", "br", "nativo", { abnt: true }) },
  { id: "br-dvorak", lang: "pt", name: "Dvorak (Brazilian)", group: "more", ...withAccents("pt", "br", "dvorak", { abnt: true }) },
  { id: "latam-dvorak", lang: "es", name: "Dvorak (Latin American)", group: "more", iso: true, ...fromXkb("latam", "dvorak", { iso: true, prefer: { "¬": "6" } }) },
];

// ---- the file ----

const record = (map) => `{ ${Object.entries(map).map(([char, key]) => `${JSON.stringify(char)}: ${JSON.stringify(key)}`).join(", ")} }`;
const rowsText = (rows) => `{ ${["digits", "top", "home", "bottom", "backslash"].filter((row) => rows[row]).map((row) => `${row}: ${JSON.stringify(rows[row])}`).join(", ")} }`;
const deadText = (dead) => `{ ${Object.entries(dead).map(([mark, stroke]) => `"\\u${mark.charCodeAt(0).toString(16).padStart(4, "0")}": ${JSON.stringify(stroke)}`).join(", ")} }`;
/** a letter of its own key, on Shift or AltGr, made with a dead key, or typed as another one */
const reaches = (layout, chars, letter) => {
  const [, mark] = letter.normalize("NFD");
  return chars.includes(letter) || Boolean(mark && layout.dead?.[mark]) || Boolean(layout.standIn?.[letter]);
};
const lines = LAYOUTS.map((layout) => {
  for (const rows of [layout.rows, layout.flat].filter(Boolean)) {
    const chars = [...Object.values(rows), ...Object.keys(layout.shifted), ...Object.keys(layout.altGraph)].join("");
    const missing = [...ALPHABET[layout.lang]].filter((letter) => !reaches(layout, chars, letter));
    if (missing.length) throw new Error(`${layout.id}: no key for ${missing.join("")}`);
  }
  const fields = [
    `lang: ${JSON.stringify(layout.lang)}`, `name: ${JSON.stringify(layout.name)}`, `group: ${JSON.stringify(layout.group)}`,
    layout.iso && "iso: true", `rows: ${rowsText(layout.rows)}`, layout.flat && `flatRows: ${rowsText(layout.flat)}`, `home: ${JSON.stringify(layout.home)}`,
    ...["shifted", "altGraph", "altGraphShifted"].map((level) => Object.keys(layout[level]).length > 0 && `${level}: ${record(layout[level])}`),
    layout.dead && `dead: ${deadText(layout.dead)}`, layout.standIn && `standIn: ${record(layout.standIn)}`, layout.third && `third: ${JSON.stringify(layout.third)}`,
    layout.angle && "angle: true",
  ];
  return `  ${JSON.stringify(layout.id)}: { ${fields.filter(Boolean).join(", ")} },\n`;
});
const standardLines = Object.entries(STANDARD).map(([lang, layout]) => {
  const levels = ["shifted", "altGraph", "altGraphShifted"].filter((level) => Object.keys(layout[level]).length).map((level) => `${level}: ${record(layout[level])}`);
  return `  ${lang}: { rows: ${rowsText(layout.rows)}, home: ${JSON.stringify(layout.home)}, ${levels.join(", ")}, dead: ${deadText(layout.dead)} },\n`;
});
writeFileSync(OUT, `/**
 * Alternative letter layouts for the on-screen keyboard. Generated by scripts/keyboard-layouts.mjs, do not edit by hand.
 * The layouts of the system come from xkeyboard-config (revision ${XKB_REVISION}), the others from what their
 * authors publish; the sources are named in that script and in THIRD_PARTY_NOTICES.md.
 * A layout only changes the drawing and the finger hints; the lessons, the progress and the statistics do not depend on it.
 */
import type { TypingLanguage } from "@typeguru/contracts";

/** a press of a key; altGraph: with AltGr held */
export interface KeyStroke { key: string; shift: boolean; altGraph?: boolean }
interface LetterRows { digits: string; top: string; home: string; bottom: string; backslash?: string }
interface LetterLayout {
  lang: TypingLanguage;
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
  /** the dead keys by the combining mark they put on the next letter; without it the layout has those of the standard one of its language */
  dead?: Readonly<Record<string, KeyStroke>>;
  /** a letter the layout cannot type and the one that is typed for it */
  standIn?: Readonly<Record<string, string>>;
  /** the keys that reach the characters of \`altGraph\` in place of AltGr, for the left and for the right hand */
  third?: readonly [string, string];
  /** the layout is published with the angle mod: its staggered rows already have the bottom-left keys shifted, and the mod is on by default */
  angle?: true;
}
export const LETTER_LAYOUTS: Readonly<Record<string, LetterLayout>> = {
${lines.join("")}};
/** the standard layouts made here, all on an ISO board */
export const STANDARD_LAYOUTS: Readonly<Record<"de" | "fr" | "pt", Pick<LetterLayout, "rows" | "home" | "shifted" | "altGraph" | "altGraphShifted" | "dead">>> = {
${standardLines.join("")}};
`);
console.log(`${lines.length} layouts written`);
