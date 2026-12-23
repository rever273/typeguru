import { groupKeys, matchesGroup, minimumCost, type DailyGroup as BlockGroup } from './blockGroups';
import type { SyncBlock } from '../sync';
import { goalSeed } from './goalSeed';

type Placement = Omit<SyncBlock, 'rot'>;
const counts: Record<BlockGroup, number[]> = {
    path: [2,3,4,5,6], earth: [1,2,3,4,5], garden: [1,2,3,4,5], trees: [1,2,3], shrubs: [2,3,4],
    brick: [3,4,5,6], stone: [3,4,5,6], planks: [3,4,5,6], structure: [4,5,6], fence: [2,3,4,5],
    lights: [1,2], beds: [1,2,3], windows: [1,2,3], roof: [3,4,5], steps: [2,3], shade: [1], seat: [1], lamp: [1,2,3], rock: [1,2], boats: [1,2], community: [3],
};
export const rules = groupKeys.flatMap(group => counts[group].map(count => ({ id: group + '-' + count, group, count })));
export type Rule = typeof rules[number];
/** D226: who the task is for: a newcomer gets only tasks that cannot spoil the map; `community`: a shared building is being built and this person takes part */
export interface DailyFor { newcomer: boolean; community: boolean }
const NEWCOMER = new Set<BlockGroup>(['community', 'garden', 'trees', 'shrubs', 'seat', 'path', 'lamp', 'rock', 'boats']);
export const allowedGroup = (group: BlockGroup, who: DailyFor): boolean => (group === 'community' ? who.community : !who.newcomer || NEWCOMER.has(group));
export interface Daily {
    day: string;
    rule: Rule;
    blocks: Placement[];
    others?: Array<Pick<Daily, "rule" | "blocks">>;
    done: boolean;
    folded: boolean;
}
export function localDay(d = new Date()) {
    return [d.getFullYear(), d.getMonth() + 1, d.getDate()].join('-');
}
export function chooseDaily(tag: string, day: string, balance: number, slots: number, previous?: Daily, who: DailyFor = { newcomer: false, community: false }): Daily | undefined {
    const swap = previous?.day === day;
    if (swap && previous.done) return;
    const others = swap ? (previous.others ?? []).filter(o => allowedGroup(o.rule.group, who)) : [];
    const available = rules.filter(r => allowedGroup(r.group, who) && r.count <= slots && minimumCost.get(r.group)! * r.count <= balance);
    const fresh = available.filter(r => r.group !== previous?.rule.group && !others.some(o => o.rule.group === r.group));
    if (swap && (others.length === 2 || !fresh.length)) {
        const [first, ...rest] = others;
        if (!first) return;
        return { ...previous, ...first, others: [...rest, {rule: previous.rule, blocks: previous.blocks}] };
    }
    // the shared building comes first for a newcomer, every day: its cells are marked, so no block goes astray
    const shared = who.newcomer && !swap ? available.filter(r => r.group === 'community') : [];
    const pool = shared.length ? shared : fresh.length || swap ? fresh : available;
    if (!pool.length) return;
    const seed = goalSeed(tag + ':' + day + ':' + swap);
    return { day, rule: pool[seed % pool.length]!, others: swap ? [...others, {rule: previous.rule, blocks: previous.blocks}] : [], blocks: [], done: false, folded: false };
}

const nearby = new Set<BlockGroup>(['garden','trees','shrubs','lights','beds','windows','seat','shade','lamp','rock','boats']);
const sameLevel = new Set<BlockGroup>(['path','fence','earth']);
const position = (b: Placement) => [b.x,b.y,b.z].join(',');
function bestGroup({rule, blocks}: Daily): Placement[] {
    let best: Placement[] = [];
    if (rule.group === 'community') return blocks;
    if (nearby.has(rule.group)) {
        // A 5x5 window can have its left and bottom edges on two different plants.
        for (const a of blocks) {
            const strip = blocks.filter(b => b.y === a.y && b.x >= a.x && b.x < a.x + 5);
            for (const z of new Set(strip.map(b => b.z))) {
                const patch = strip.filter(b => b.z >= z && b.z < z + 5);
                if (patch.length > best.length) best = patch;
            }
        }
        return best;
    }
    const todo = new Map(blocks.map(b => [position(b), b]));
    for (const [key, start] of todo) {
        todo.delete(key);
        const part = [start];
        for (const b of part) {
            for (const [dx,dy,dz] of directions) {
                if (dy && sameLevel.has(rule.group)) continue;
                const k = [b.x+dx,b.y+dy,b.z+dz].join(',');
                const next = todo.get(k);
                if (next) { todo.delete(k); part.push(next); }
            }
        }
        if (rule.group === 'structure' && [new Set(part.map(b => b.x)), new Set(part.map(b => b.y)), new Set(part.map(b => b.z))]
            .filter(axis => axis.size > 1).length < 2) part.length = Math.min(part.length, rule.count - 1);
        if (part.length > best.length) best = part;
    }
    return best;
}
const directions = [[1,0,0],[-1,0,0],[0,0,1],[0,0,-1],[0,1,0],[0,-1,0]] as const;
export const dailyCount = (s: Daily) => s.done ? s.rule.count : bestGroup(s).length;
export function addPlacement(s: Daily, b: Placement): Daily {
    if (s.done || !matchesGroup(b.type, s.rule.group) || (s.rule.group === 'earth' && b.y !== 0)
        || s.blocks.some(old => old.id === b.id)) return s;
    const blocks = s.blocks.filter(old => position(old) !== position(b));
    if (blocks.length >= 64) {
        const keep = new Set(bestGroup(s));
        blocks.splice(Math.max(0, blocks.findIndex(old => !keep.has(old))), 1);
    }
    const next = { ...s, blocks: [...blocks, b] };
    if (dailyCount(next) >= s.rule.count) return { ...next, done: true, folded: true, blocks: [], others: [] };
    return next;
}
export function removePlacement(s: Daily, id: number): Daily {
    const keep = (b: Placement) => b.id !== id;
    if (s.blocks.every(keep) && s.others?.every(o => o.blocks.every(keep))) return s;
    return { ...s, blocks: s.blocks.filter(keep), others: s.others?.map(o => ({ ...o, blocks: o.blocks.filter(keep) })) };
}
function restoreOption(entry: Pick<Daily, 'rule' | 'blocks'>) {
    const rule = rules.find(r => r.id === entry?.rule?.id);
    if (!rule || !Array.isArray(entry.blocks) || entry.blocks.length > 64 ||
        !entry.blocks.every(b => [b.id,b.x,b.y,b.z].every(Number.isSafeInteger) && matchesGroup(b.type,rule.group))) throw Error();
    return {rule, blocks:entry.blocks};
}
export function restoreDaily(raw: string | null): Daily | undefined {
    try {
        const s: Daily = JSON.parse(raw ?? 'null');
        if (s && typeof s.day === 'string' && typeof s.done === 'boolean' && typeof s.folded === 'boolean'
            && (!s.others || s.others.length <= 2))
            return { ...s, ...restoreOption(s), others: s.others?.map(restoreOption) };
    } catch { /* discard obsolete data */ }
}
