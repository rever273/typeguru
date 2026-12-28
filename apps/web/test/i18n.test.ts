import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import i18n, { LANGUAGES, loadLanguage } from "../src/i18n";
import { resources } from "../src/i18n/allResources";
import shared from "virtual:typeguru-locale/en";

const src = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
const PLURAL = /_(zero|one|two|few|many|other)$/;

/** every text of a locale by its dotted key */
function flat(node: unknown, prefix = "", out = new Map<string, string>()): Map<string, string> {
  if (typeof node === "string") out.set(prefix, node);
  else for (const [k, v] of Object.entries(node as Record<string, unknown>)) flat(v, prefix ? `${prefix}.${k}` : k, out);
  return out;
}
const texts = new Map(LANGUAGES.map((l) => [l.code, flat(resources[l.code].translation)]));
const en = texts.get("en")!;
const base = (key: string) => key.replace(PLURAL, "");
const keysOf = (m: Map<string, string>) => [...new Set([...m.keys()].map(base))].sort();
/** the {{values}} and <tags> a text uses */
const slots = (s: string) => [...new Set(s.match(/\{\{\w+\}\}|<\/?\w+\/?>/g) ?? [])].sort();

const sources = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const file = path.join(dir, name);
  if (statSync(file).isDirectory()) return name === "locales" ? [] : sources(file);
  return /\.tsx?$/.test(name) ? [readFileSync(file, "utf8")] : [];
});

afterAll(async () => { await i18n.changeLanguage("en"); });

describe("interface languages", () => {
  it("starts in English", () => {
    expect(i18n.language).toBe("en");
  });

  it.each(LANGUAGES.map((l) => l.code))("%s has every key of English and no others, none empty", (code) => {
    const m = texts.get(code)!;
    expect(keysOf(m)).toEqual(keysOf(en));
    expect([...m].filter(([, v]) => v.trim() === "")).toEqual([]);
  });

  it.each(LANGUAGES.map((l) => l.code))("%s has no visibly corrupted translations", (code) => {
    const broken = [...texts.get(code)!].filter(([, value]) => /\?{3,}|\uFFFD/.test(value));
    expect(broken.map(([key]) => key)).toEqual([]);
  });

  it.each(LANGUAGES.map((l) => l.code))("%s has every plural form its grammar needs", (code) => {
    const m = texts.get(code)!;
    const categories = new Intl.PluralRules(code).resolvedOptions().pluralCategories;
    const plural = new Set([...en.keys()].filter((k) => PLURAL.test(k)).map(base));
    expect([...plural].flatMap((k) => categories.map((c) => `${k}_${c}`)).filter((k) => !m.has(k))).toEqual([]);
  });

  it.each(LANGUAGES.map((l) => l.code))("%s uses the same values and tags as English", (code) => {
    const wrong = [...texts.get(code)!].filter(([key, value]) => {
      const source = en.get(key) ?? en.get(`${base(key)}_other`)!;
      return slots(value).join() !== slots(source).join();
    });
    expect(wrong.map(([key]) => key)).toEqual([]);
  });

  it("knows every key the pages ask for", () => {
    const namespaces = Object.keys(resources.en.translation).join("|");
    const known = new Set(keysOf(en));
    // a literal key: "namespace.name" in quotes (templates with ${…} are built from lists the other tests cover)
    const used = sources(src).flatMap((s) => [...s.matchAll(new RegExp(`"((?:${namespaces})\\.[\\w.]+)"`, "g"))].map((m) => m[1]!));
    expect(used.length).toBeGreaterThan(200);
    expect([...new Set(used)].filter((k) => !known.has(k))).toEqual([]);
  });

  it("has every world text that pages outside the world show without the world's own file", () => {
    const outside = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
      const file = path.join(dir, name);
      if (statSync(file).isDirectory()) return name === "locales" || file === path.join(src, "world") ? [] : outside(file);
      return /\.tsx?$/.test(name) ? [readFileSync(file, "utf8")] : [];
    });
    // whole keys and the fixed beginnings of built ones ("world.ideas.items." + id)
    const used = [...outside(src), readFileSync(path.join(src, "world", "WorldAbout.tsx"), "utf8")].flatMap((s) => [...s.matchAll(/["'`](world\.\w[\w.]*)/g)].map((m) => m[1]!.replace(/\.$/, "")));
    const has = (key: string) => key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], shared) !== undefined;
    expect(used.length).toBeGreaterThan(10);
    expect([...new Set(used)].filter((key) => !has(key))).toEqual([]);
    expect(has("world.errors")).toBe(false);
  });

  it("picks the Russian plural form by the number", async () => {
    await loadLanguage("ru");
    await i18n.changeLanguage("ru");
    expect([1, 3, 5, 21].map((count) => i18n.t("chat.reportCount", { count }))).toEqual(["1 жалоба", "3 жалобы", "5 жалоб", "21 жалоба"]);
  });
});
