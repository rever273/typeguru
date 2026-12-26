// The word forms of a Hunspell dictionary (index.aff and index.dic as the npm packages dictionary-* have them). A build input, never bundled.
import { readFileSync } from "node:fs";
import path from "node:path";

const lines = (text: string) => text.split(/\r?\n/);

/**
 * Every form of the dictionary: its stems with their prefixes and suffixes. `capitals`: stems written with a capital too, all in small letters
 * (German nouns, but also names: the caller sorts those out). Forms with a mark inside (l'homme) are left out, and so are compounds.
 */
export function hunspellForms(dir: string, { capitals = false } = {}): Set<string> {
  interface Affix { suffix: boolean; strip: string; add: string; flags: string[]; when: RegExp }
  const affixes = new Map<string, Affix[]>();
  const head = lines(readFileSync(path.join(dir, "index.aff"), "utf8"));
  const option = (name: string) => head.find((line) => line.startsWith(`${name} `))?.split(/\s+/)[1];
  const pairs = option("FLAG") === "long";
  const flagsOf = (text: string): string[] => (pairs ? text.match(/../gsu) ?? [] : [...text]);
  for (const line of head) {
    const [kind, flag, strip, add, when = "."] = line.split(/\s+/);
    if ((kind !== "SFX" && kind !== "PFX") || !add || (/^[YN]$/.test(strip!) && /^\d+$/.test(add))) continue;
    const suffix = kind === "SFX";
    const [text, flags = ""] = add.split("/");
    if (/['’-]/.test(text!)) continue;
    const list = affixes.get(flag!) ?? [];
    affixes.set(flag!, list);
    list.push({ suffix, strip: strip === "0" ? "" : strip!, add: text === "0" ? "" : text!, flags: flagsOf(flags), when: new RegExp(suffix ? `${when}$` : `^${when}`) });
  }
  const noStem = new Set([option("NEEDAFFIX"), option("ONLYINCOMPOUND")].filter(Boolean));
  const forbidden = option("FORBIDDENWORD");
  const forms = new Set<string>();
  const grow = (word: string, flags: readonly string[], suffixes: number, prefixed: boolean): void => {
    if (!flags.some((flag) => noStem.has(flag))) forms.add(capitals ? word.toLowerCase() : word);
    for (const flag of flags) for (const { suffix, strip, add, flags: more, when } of affixes.get(flag) ?? []) {
      if (!when.test(word)) continue;
      if (suffix && suffixes < 2 && word.endsWith(strip)) {
        // prefixes of the stem go with the suffixed form too
        const prefixes = flags.filter((f) => affixes.get(f)?.some((a) => !a.suffix));
        grow(word.slice(0, word.length - strip.length) + add, [...more, ...prefixes], suffixes + 1, prefixed);
      } else if (!suffix && !prefixed && word.startsWith(strip)) grow(add + word.slice(strip.length), more, suffixes, true);
    }
  };
  for (const line of lines(readFileSync(path.join(dir, "index.dic"), "utf8")).slice(1)) {
    const [word, flags = ""] = line.split(/\s/)[0]!.split("/");
    const list = flagsOf(flags);
    if (word && (capitals || word === word.toLowerCase()) && !(forbidden && list.includes(forbidden))) grow(word, list, 0, false);
  }
  return forms;
}
