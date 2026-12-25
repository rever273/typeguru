import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BLOCK_TYPES } from '@typeguru/core';

const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const rgb = (hex: string): number[] => [1, 3, 5].map((i) => linear(parseInt(hex.slice(i, i + 2), 16) / 255));
const luminance = ([r, g, b]: number[]): number => 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
const contrast = (a: number[], b: number[]): number => {
    const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
    return (x! + 0.05) / (y! + 0.05);
};
/** the linear colour of .block-name: the same hue and strength (OKLab), the lightness between the two bounds */
function shown(hex: string, low: number, high: number): number[] {
    const [r, g, b] = rgb(hex) as [number, number, number];
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    const L = Math.min(high, Math.max(low, 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s));
    const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
    const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
    const [x, y, z] = [(L + 0.3963377774 * A + 0.2158037573 * B) ** 3, (L - 0.1055613458 * A - 0.0638541728 * B) ** 3, (L - 0.0894841775 * A - 1.291485548 * B) ** 3];
    return [4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z, -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z, -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z].map((v) => Math.min(1, Math.max(0, v)));
}

describe('the colour of a block\'s name', () => {
    const css = readFileSync(new URL('../src/styles/typing/world-lines.css', import.meta.url), 'utf8');
    const bounds = [...css.matchAll(/clamp\(([\d.]+), l, ([\d.]+)\)/g)].map((m) => [Number(m[1]), Number(m[2])] as const);
    it('is set for every block', () => {
        expect(BLOCK_TYPES.filter((t) => !/^#[0-9a-f]{6}$/i.test(t.color)).map((t) => t.id)).toEqual([]);
    });
    it('can be read on both themes, on the page and on a panel', () => {
        expect(bounds).toHaveLength(2);
        const [dark, light] = bounds as [readonly [number, number], readonly [number, number]];
        const weak = (paper: string, [low, high]: readonly [number, number]) => BLOCK_TYPES.filter((t) => contrast(shown(t.color, low, high), rgb(paper)) < 4.5).map((t) => t.id);
        for (const paper of ['#0f1218', '#171c24']) expect(weak(paper, dark)).toEqual([]);
        for (const paper of ['#f3f5f9', '#ffffff']) expect(weak(paper, light)).toEqual([]);
    });
});
