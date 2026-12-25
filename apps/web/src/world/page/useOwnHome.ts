import { useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { useTranslation } from 'react-i18next';
import type { WorldHomeState } from '@typeguru/contracts';
import { ApiRequestError, cancelWorldHome, saveWorldHomeSettings } from '../../api';
import type { WorldEngine } from '../engine';
import { ENTRY_KEY, store, type Notice } from '../worldPageConfig';

type SetHome = Dispatch<SetStateAction<WorldHomeState | null>>;

/** TG_013 stage 4: the account's own home (from the server): its key, and giving up a place chosen but not built yet */
export function useOwnHome(engineRef: RefObject<WorldEngine | null>, home: WorldHomeState | null, setHome: SetHome, show: (n: Notice) => void) {
    const { t } = useTranslation();
    const homeKey = home?.key;
    const homeKeyRef = useRef(homeKey);
    homeKeyRef.current = homeKey;
    useEffect(() => {
        engineRef.current?.setOwnHome(homeKey);
    }, [homeKey]);
    const hasHome = !!home && !home.expired && (home.status === 'building' || home.status === 'completed');
    const [cancelling, setCancelling] = useState(false);
    const cancelChoice = async () => {
        if (!homeKey || home?.status !== 'pending' || cancelling) return;
        if (!window.confirm(t('world.home.confirmCancelChoice'))) return;
        setCancelling(true);
        try {
            const current = await cancelWorldHome(homeKey);
            setHome(previous => previous?.status === 'pending' && previous.key === homeKey ? current : previous);
            if (current.status !== 'none') show({ key: 'world.plant.errors.HOME_CHANGED', tone: 'bad' });
        } catch {
            show({ key: 'world.errors.generic', tone: 'bad' });
        } finally {
            setCancelling(false);
        }
    };
    return { homeKey, homeKeyRef, hasHome, cancelling, cancelChoice };
}

/** TG_013 stage 7: what the home panel changes: the entry preference (kept in this browser), the settings of the home and its link */
export function useHomeSettings(setHome: SetHome, refreshPlots: RefObject<(force?: boolean) => void>, show: (n: Notice) => void) {
    const { t } = useTranslation();
    const [entryHome, setEntryHomeState] = useState(() => store.get<boolean>(ENTRY_KEY, false));
    const setEntryHome = (on: boolean) => {
        store.set(ENTRY_KEY, on);
        setEntryHomeState(on);
    };
    const copyHomeLink = (key: string) => {
        const url = `${window.location.origin}/world?home=${key}`;
        void navigator.clipboard?.writeText(url).then(
            () => show({ key: 'world.myHome.copied', tone: 'info' }),
            () => show({ key: 'world.errors.generic', tone: 'bad' }),
        );
    };
    const saveHomeSettings = async (patch: { showStats?: boolean; plaqueStyle?: string; mailboxFinish?: string }) => {
        try {
            const h = await saveWorldHomeSettings(patch as Parameters<typeof saveWorldHomeSettings>[0]);
            setHome(h);
            refreshPlots.current();
        } catch (e) {
            const code = e instanceof ApiRequestError ? e.code : 'NETWORK';
            show({ key: t(`world.errors.${code}`, { defaultValue: '' }) ? `world.errors.${code}` : 'world.errors.generic', tone: 'bad' });
        }
    };
    return { entryHome, setEntryHome, copyHomeLink, saveHomeSettings };
}
