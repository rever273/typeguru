import { useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { useTranslation } from 'react-i18next';
import type { WorldHomeState, WorldState } from '@typeguru/contracts';
import { treeStage, type TreeSpecies } from '@typeguru/core';
import { ApiRequestError, fetchWorldHome, plantWorldTree } from '../../api';
import type { WorldEngine } from '../engine';
import type { WorldPlots } from './useWorldPlots';
import type { PlantSpot } from '../WorldPlantPicker';
import { requestId, type Notice } from '../worldPageConfig';

export type Planting = ReturnType<typeof usePlanting>;

/** TG_013 stage 6: the planting step of a home (species, cell, preview size) */
export function usePlanting({ state, home, homeKey, setHome, show, refreshCrowd, refreshPlots }: {
    state: WorldState | null;
    home: WorldHomeState | null;
    homeKey: string | undefined;
    setHome: Dispatch<SetStateAction<WorldHomeState | null>>;
    show: (n: Notice) => void;
    refreshCrowd: RefObject<() => void>;
    refreshPlots: RefObject<(force?: boolean) => void>;
}) {
    const { t } = useTranslation();
    const [plantSpecies, setPlantSpecies] = useState<TreeSpecies | null>(null);
    const [plantCell, setPlantCell] = useState<PlantSpot | null>(null);
    const plantStage = treeStage(state?.progress.chars ?? 0);
    const [plantSpots, setPlantSpots] = useState<PlantSpot[]>([]);
    const [planting, setPlanting] = useState(false);
    useEffect(() => {
        setPlantCell(null);
        setPlantSpecies(null);
    }, [homeKey]);
    const plantReq = useRef<{ sig: string; id: string } | null>(null);
    const plantHere = async () => {
        if (!home?.key || (home.status !== 'building' && !(home.status === 'pending' && state?.admin)) || !home.revision || !plantSpecies || !plantCell || planting) return;
        const sig = `${home.key}:${plantSpecies}:${plantCell.x},${plantCell.z}`;
        if (plantReq.current?.sig !== sig) plantReq.current = { sig, id: requestId() };
        setPlanting(true);
        try {
            const latest = await fetchWorldHome();
            if (latest.key !== home.key || !latest.revision) {
                setHome(latest);
                throw new ApiRequestError('HOME_CHANGED', 'The selected home changed', 409);
            }
            const h = await plantWorldTree({ requestId: plantReq.current.id, species: plantSpecies, x: plantCell.x, z: plantCell.z, expectedKey: home.key, expectedRevision: latest.revision });
            setHome(h);
            setPlantCell(null);
            setPlantSpecies(null);
            show({ key: 'world.plant.done', tone: 'info' });
            refreshCrowd.current();
            refreshPlots.current();
        } catch (e) {
            const code = e instanceof ApiRequestError ? e.code : 'NETWORK';
            const d = e instanceof ApiRequestError ? (e.details as { kind?: string } | undefined) : undefined;
            if (code === 'HOME_CHANGED' || code === 'STRUCTURE_INCOMPLETE' || code === 'HOME_COMPLETE') fetchWorldHome().then(setHome).catch(() => {});
            const key = code === 'TREE_BLOCKED' ? `world.plant.errors.${d?.kind ?? 'obstruction'}` : `world.plant.errors.${code}`;
            show({ key: t(key, { defaultValue: '' }) ? key : t(`world.errors.${code}`, { defaultValue: '' }) ? `world.errors.${code}` : 'world.errors.generic', tone: 'bad' });
        } finally {
            setPlanting(false);
        }
    };
    return { plantSpecies, setPlantSpecies, plantCell, setPlantCell, plantStage, plantSpots, setPlantSpots, planting, plantHere };
}

/** the trees and plaques of the homes in view, with the tree being chosen and the cells it could stand in */
export function usePlantsOnMap(engineRef: RefObject<WorldEngine | null>, { plotTrees, plotPlaques }: WorldPlots, { plantSpecies, plantCell, plantStage, plantSpots }: Planting, plantOpen: boolean): void {
    useEffect(() => {
        const engine = engineRef.current;
        if (!engine) return;
        const preview = plantOpen && plantSpecies && plantCell && plantSpots.some(p => p.x === plantCell.x && p.z === plantCell.z) ? [{ species: plantSpecies, stage: plantStage, x: plantCell.x, z: plantCell.z, ghost: true }] : [];
        engine.setTrees([...plotTrees, ...preview]);
        engine.setTreeSpots(plantOpen ? plantSpots.map((p) => ({ x: p.x, z: p.z, chosen: !!plantCell && p.x === plantCell.x && p.z === plantCell.z })) : []);
    }, [plotTrees, plantOpen, plantSpecies, plantCell, plantStage, plantSpots]);
    useEffect(() => {
        engineRef.current?.setPlaques(plotPlaques);
    }, [plotPlaques]);
}
