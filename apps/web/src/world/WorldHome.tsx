import { useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { HOME_MATERIALS, ridgeOf, FAMILY_SPECS, HOME_FAMILIES, planHome, randomRecipe, recipeProblem, seededRandom, type HomeFamily, type HomeRecipe } from '@typeguru/core';
import type { WorldEngine } from './engine';
import { GoalButton, type GoalControl } from './goals/GoalButton';
import { currentLocale } from '../i18n';

type Patch = Partial<HomeRecipe>;

/** a change that keeps the design buildable; a chimney that no longer fits is dropped rather than refusing the change */
function adjust(r: HomeRecipe, patch: Patch): HomeRecipe | null {
    let next: HomeRecipe = { ...r, ...patch };
    if (recipeProblem(next) === 'CHIMNEY') next = { ...next, chimney: false };
    return recipeProblem(next) === null ? next : null;
}

const range = (lo: number, hi: number): number[] => Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);

/**
 * TG_013 stage 2: the home designer (the "My Home" tab). A large live picture of the saved-style recipe, a few contextual controls that
 * only offer combinations that work, material swatches of compatible pieces, and "Another design".
 * A saved target stays in this browser. "Try on the map" hands the recipe to the map preview.
 */
export function WorldHome({ goal, engine, recipe, onChange, onTry, cancelChoice }: { goal: GoalControl; cancelChoice?: ReactNode; engine: WorldEngine; recipe: HomeRecipe; onChange: (r: HomeRecipe) => void; onTry: () => void }) {
    const { t } = useTranslation();
    const spec = FAMILY_SPECS[recipe.family];
    // the picture does not change with the turn of the whole home
    const shown = useMemo(() => {
        const plan = planHome({ ...recipe, rot: 0 });
        return { plan, image: engine.preview(plan.elements, 720, 480) };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [engine, JSON.stringify({ ...recipe, rot: 0 })]);
    const { plan } = shown;
    const set = (patch: Patch) => {
        const next = adjust(recipe, patch);
        if (next) onChange(next);
    };
    const family = (f: HomeFamily) => onChange(randomRecipe(f, seededRandom(Math.floor(Math.random() * 1e9))));
    const another = () => onChange({ ...randomRecipe(recipe.family, seededRandom(Math.floor(Math.random() * 1e9))), rot: recipe.rot });
    const ok = (patch: Patch) => {
        const next = adjust(recipe, patch);
        return next !== null && (!patch.chimney || next.chimney);
    };

    const select = (label: string, key: 'floors' | 'w' | 'd', lo: number, hi: number) =>
        lo === hi ? null : (
            <label className="world-home-field">
                <span>{label}</span>
                <select value={recipe[key]} onChange={(e) => set({ [key]: Number(e.target.value) } as Patch)}>
                    {range(lo, hi).map((n) => (
                        <option key={n} value={n} disabled={!ok({ [key]: n } as Patch)}>
                            {n}
                        </option>
                    ))}
                </select>
            </label>
        );
    const toggle = (label: string, key: 'porch' | 'wing' | 'chimney', offered: boolean) => {
        if (!offered || (key === 'porch' && spec.porch === 'always')) return null;
        const reason = key === 'porch' && spec.porch === 'always' ? t('world.home.always') : !offered ? t('world.home.notOffered') : key === 'chimney' && !recipe.chimney && !ok({ chimney: true }) ? t('world.home.chimneyNeedsRidge') : '';
        const forced = key === 'porch' && spec.porch === 'always';
        return (
            <label className="world-home-check" title={reason || undefined}>
                <input type="checkbox" checked={recipe[key]} disabled={!offered || forced || (!recipe[key] && !ok({ [key]: true } as Patch))} onChange={(e) => set({ [key]: e.target.checked } as Patch)} />
                <span>{label}</span>
            </label>
        );
    };
    const swatches = (label: string, key: 'wall' | 'trim' | 'roof' | 'window' | 'door' | 'chim' | 'floor', ids: readonly string[]) => {
        const all = key === 'chim' ? HOME_MATERIALS.chimney : HOME_MATERIALS[key];
        const flat = key === 'roof' && recipe.roofKind === 3;
        const list = [...new Set([...ids, ...all])].filter((id, i, a) =>
            !flat || a.findIndex((other) => ridgeOf(other) === ridgeOf(id)) === i);
        const sample = (id: string) => flat ? ridgeOf(id) : id;
        return (
            <div className="world-home-swatches" role="radiogroup" aria-label={label}>
                <span>{label}</span>
                {list.map((id) => (
                    <button key={id} type="button" role="radio" aria-checked={sample(recipe[key] ?? '') === sample(id)} className={sample(recipe[key] ?? '') === sample(id) ? 'active' : ''} title={t(`worldBlocks.${sample(id)}`)} aria-label={t(`worldBlocks.${sample(id)}`)} onClick={() => set({ [key]: id } as Patch)}>
                        <img src={engine.icon(sample(id))} alt="" width={26} height={26} />
                    </button>
                ))}
            </div>
        );
    };
    const p = spec.palettes;
    return (
        <div className="world-home">
            <p className="muted">{t('world.home.lead')}</p>
            <div className="world-home-families" role="radiogroup" aria-label={t('world.home.family')}>
                {HOME_FAMILIES.map((f) => (
                    <button key={f} type="button" role="radio" aria-checked={recipe.family === f} className={`world-ideas-tab${recipe.family === f ? ' active' : ''}`} onClick={() => (recipe.family === f ? another() : family(f))}>
                        {t(`world.home.families.${f}`)}
                    </button>
                ))}
            </div>
            <div className="world-home-model"><img className="world-home-picture" src={shown.image} alt={t(`world.home.families.${recipe.family}`)} />
            <p className="muted" aria-live="polite">
                {t('world.home.stats', { w: plan.size.width, d: plan.size.depth, h: plan.size.height, blocks: plan.cost.blocks, cost: plan.cost.total.toLocaleString(currentLocale()) })}
            </p>
            <p className="muted">{t('world.home.previewOnly')}</p>
            </div><div className="world-home-options"><div className="world-home-controls">
                {select(t('world.home.floors'), 'floors', spec.floors[0], spec.floors[1])}
                {select(t('world.home.width'), 'w', spec.w[0], spec.w[1])}
                {select(t('world.home.depth'), 'd', spec.d[0], spec.d[1])}
                {spec.roofKinds.length > 1 && (
                    <label className="world-home-field">
                        <span>{t('world.home.roof')}</span>
                        <select value={recipe.roofKind} onChange={(e) => set({ roofKind: Number(e.target.value) as HomeRecipe['roofKind'] })}>
                            {spec.roofKinds.map((k) => (
                                <option key={k} value={k} disabled={!ok({ roofKind: k as HomeRecipe['roofKind'] })}>
                                    {t(`world.home.roofKinds.${k}`)}
                                </option>
                            ))}
                        </select>
                    </label>
                )}
                <label className="world-home-field">
                    <span>{t('world.home.entry')}</span>
                    <select value={recipe.entry} onChange={(e) => set({ entry: Number(e.target.value) as HomeRecipe['entry'] })}>
                        {[0, 1, 2].map((k) => (
                            <option key={k} value={k}>
                                {t(`world.home.entries.${k}`)}
                            </option>
                        ))}
                    </select>
                </label>
                {toggle(t('world.home.porch'), 'porch', spec.porch !== 'no')}
                {toggle(t('world.home.wing'), 'wing', spec.wing)}
                {toggle(t('world.home.chimney'), 'chimney', true)}
            </div>
            <div className="world-home-materials">
                <strong>{t('world.home.materials')}</strong>
                {swatches(t('world.home.wall'), 'wall', p.wall)}
                {swatches(t('world.home.trim'), 'trim', p.trim)}
                {swatches(t('world.home.roofMaterial'), 'roof', p.roof)}
                {swatches(t('world.home.window'), 'window', p.window)}
                {swatches(t('world.home.door'), 'door', p.door)}
                {swatches(t('world.home.floorMaterial'), 'floor', p.floor)}
                {recipe.chimney && swatches(t('world.home.chim'), 'chim', ['chimney_brick', 'chimney_stone', 'chimney_dark'])}
            </div>
            </div><div className="world-home-actions">
                {cancelChoice}
                <GoalButton control={goal} project={{ kind: 'home', recipe }} />
                <button type="button" className="btn" onClick={another}>
                    <i className="pi pi-refresh" aria-hidden="true" /> {t('world.home.another')}
                </button>
                <button type="button" className="btn btn-primary" onClick={onTry}>
                    {t('world.home.try')}
                </button>
            </div>

        </div>
    );
}
