import { useTranslation } from 'react-i18next';
import { TREE_SPECIES, TREE_STAGE_CHARS, type TreeSpecies } from '@typeguru/core';
import { currentLocale } from '../i18n';

export type PlantSpot = { x: number; z: number };

/**
 * TG_013 stage 6: "Choose your tree". Planting is a distinct, explicit last step: the person picks a species, looks at it young and mature
 * on the map, picks one of the highlighted yard cells (by click, or from the list) and presses Plant. Nothing is chosen for them.
 */
export function WorldPlantPicker({
    pending,
    species,
    cell,
    spots,
    busy,
    onSpecies,
    onCell,
    onPlant,
}: {
    pending: boolean;
    species: TreeSpecies | null;
    cell: PlantSpot | null;
    spots: PlantSpot[];
    busy: boolean;
    onSpecies: (s: TreeSpecies) => void;
    onCell: (c: PlantSpot | null) => void;
    onPlant: () => void;
}) {
    const { t } = useTranslation();
    const value = cell ? `${cell.x},${cell.z}` : '';
    return (
        <div className="world-plant" role="group" aria-label={t('world.plant.title')}>
            <strong>{t('world.plant.title')}</strong>
            {pending && <p role="status">{t('world.plant.activate')}</p>}
            <div className="world-guide-modes" role="radiogroup" aria-label={t('world.plant.species')}>
                {TREE_SPECIES.map((s) => (
                    <button key={s} type="button" role="radio" aria-checked={species === s} className={`btn ${species === s ? 'btn-primary' : ''}`} onClick={() => onSpecies(s)}>
                        {t(`world.plant.sp.${s}`)}
                    </button>
                ))}
            </div>
            {spots.length === 0 ? (
                <p className="bad">{t('world.plant.noSpot')}</p>
            ) : (
                <label className="world-plant-cell">
                    <span>{t('world.plant.cell')}</span>
                    <select
                        value={value}
                        onChange={(e) => {
                            const [x, z] = e.target.value.split(',').map(Number);
                            onCell(e.target.value ? { x: x!, z: z! } : null);
                        }}
                    >
                        <option value="">{t('world.plant.pick')}</option>
                        {spots.map((p) => (
                            <option key={`${p.x},${p.z}`} value={`${p.x},${p.z}`}>
                                {p.x}, {p.z}
                            </option>
                        ))}
                    </select>
                </label>
            )}
            <p className="muted">{t('world.plant.growth', { first: TREE_STAGE_CHARS[1].toLocaleString(currentLocale()), last: TREE_STAGE_CHARS[4].toLocaleString(currentLocale()) })}</p>
            <p className="muted">{t('world.plant.final')}</p>
            <div className="world-try-actions">
                <button type="button" className="btn btn-primary" disabled={pending || busy || !species || !cell || !spots.some(p => p.x === cell.x && p.z === cell.z)} onClick={onPlant}>
                    <i className="pi pi-check" aria-hidden="true" /> {t('world.plant.go')}
                </button>
            </div>
        </div>
    );
}
