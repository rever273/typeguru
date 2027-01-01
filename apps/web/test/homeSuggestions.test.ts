import { describe, expect, it } from 'vitest';
import { chunkOf, isWallDecor } from '@typeguru/core';
import { groupTypes } from '../src/world/goals/blockGroups';
import { chooseHomeTasks, summarisePlot, type PlotSummary } from '../src/world/goals/homeSuggestions';
import { assignHomeTheme, readSelection, suggestions, themeNames, type Suggestion } from '../src/world/goals/homeThemes';
import { PENDING_BASE, type SyncBlock } from '../src/world/sync';

const site = { plot: [-2,-2,2,2] as [number,number,number,number], core: [-1,-1,1,0] as [number,number,number,number] };
const cell = (x:number,z:number,type:string,y=1,rot=0): SyncBlock => ({id:100+x*10+z+y,x,y,z,type,rot});
const ground = Array.from({length:25},(_,i) => cell(i%5-2,Math.floor(i/5)-2,'grass',0));
const read = (...blocks:SyncBlock[]) => summarisePlot(site,()=>true,(cx,cz) =>
    [...ground,...blocks].filter(b=>chunkOf(b.x)===cx && chunkOf(b.z)===cz))!;
const spacious: PlotSummary = {done:new Set(),space:14,walls:16,path:true};

describe('home suggestions',()=>{
    it('ten distinct stable themes and only available blocks',()=>{
        expect(themeNames).toHaveLength(10);
        for (const id of suggestions) expect(groupTypes(id).length,id).toBeGreaterThan(0);
        const sets = new Set<string>();
        for (const theme of themeNames) {
            const items = chooseHomeTasks('plot',theme,spacious);
            expect(new Set(items).size).toBe(3);
            expect(chooseHomeTasks('plot',theme,spacious)).toEqual(items);
            sets.add([...items].sort().join());
        }
        expect(sets.size).toBe(10);
        expect(new Set(Array.from({length:150},(_,i)=>assignHomeTheme('owner.'+i))).size).toBe(10);
    });
    it('keeps the other two suggestions when replacing one and restores the new list',()=>{
        const old = chooseHomeTasks('a','entrance',spacious);
        const replacement = chooseHomeTasks('a','entrance',spacious,old,old[0]);
        expect(replacement).not.toContain(old[0]);
        expect(replacement.slice(0,2)).toEqual(old.slice(1));
        expect(readSelection(JSON.stringify({theme:'entrance',items:replacement}))?.items).toEqual(replacement);
        expect(readSelection('{"theme":"garden","items":["stale"]}')).toBeNull();
        expect(readSelection('{')).toBeNull();
    });
    it('goes on down the list when replacing again: it does not alternate between two', () => {
        const first = chooseHomeTasks('a','entrance',spacious);
        const second = chooseHomeTasks('a','entrance',spacious,first,first[0]);
        const added = second.find(id => !first.includes(id))!;
        const third = chooseHomeTasks('a','entrance',spacious,second,added);
        expect(third).not.toContain(first[0]);
        expect(third).not.toContain(added);
    });
    it('uses wall fittings when ground is full and keeps existing objects',()=>{
        const tight = { ...spacious,space:0,done:new Set<Suggestion>(['seat']) };
        const items = chooseHomeTasks('a','garden',tight,['seat']);
        expect(items).toHaveLength(2);
        expect(items).not.toContain('seat');
        expect(items.every(id=>isWallDecor(groupTypes(id)[0]))).toBe(true);
        expect(chooseHomeTasks('a','garden',{...tight,done:new Set(),walls:0})).toEqual([]);
    });
    it('counts different upgrades across all themes and retires at three',()=>{
        const two=read(cell(-2,1,'flowers_red'),cell(2,1,'flowers_yellow'),cell(-1,1,'mailbox'));
        expect(two.done.size).toBe(2);
        for (const theme of themeNames) {
            expect(chooseHomeTasks('a',theme,two)).toHaveLength(1);
            expect(chooseHomeTasks('a',theme,{...two,done:new Set(['mail','garden','seat'])})).toEqual([]);
        }
    });
    it('defers evaluation across missing chunks, even at negative coordinates',()=>{
        expect(summarisePlot(site,(x,z)=>x>=0 && z>=0,()=>[])).toBeNull();
    });
    it('counts existing work, excludes optimistic and neighbouring objects, and reopens after removal',()=>{
        const old = read(cell(-2,1,'flowers_yellow'),cell(3,1,'bench'),{...cell(2,1,'mailbox'),id:PENDING_BASE});
        expect([...old.done]).toEqual(['garden']);
        expect(read().done.size).toBe(0);
    });
    it('uses all attached wall pieces, including multiple faces at one position',()=>{
        const before=read(cell(0,0,'red_brick'),cell(1,1,'red_brick'));
        const after=read(cell(0,0,'red_brick'),cell(1,1,'red_brick'),cell(0,1,'wall_lantern'),cell(0,1,'drainpipe',1,3));
        expect(after.done.has('lights') && after.done.has('drain')).toBe(true);
        expect(after.walls).toBeLessThan(before.walls);
    });
    it('needs a complete path from the door to the boundary, not a foundation or stray tile',()=>{
        const door=cell(0,0,'door_wood');
        const path=cell(0,1,'garden_path');
        expect(read(door,path,cell(1,2,'sidewalk')).done.has('path')).toBe(false);
        expect(read(door,path,cell(0,2,'paving_grey')).done.has('path')).toBe(true);
        expect(read(door,cell(0,1,'bench')).path).toBe(false);
        expect(read(cell(1,0,'door_red',1,1),cell(2,0,'brick_path')).done.has('path')).toBe(true);
    });
});
