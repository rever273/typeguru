import { WorldWelcome, previewEarn, previewWelcome } from './WorldWelcome';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { isTouchDevice } from '../components/touchTyping';
import type { WorldHomeState, WorldState } from '@typeguru/contracts';
import {
    WORLD_GUEST_BUILD_LIMIT,
    blockType,
    chunkOf,
} from '@typeguru/core';
import { fetchWorldLastBuild, fetchWorldHome } from '../api';
import { useProjectGoal, useWorldViewer } from './goals/projectGoal';
import { HomeSuggestions, useHomeProgress, suggestionKey } from './goals/HomeSuggestionsPanel';
import type { Suggestion } from './goals/homeThemes';
import { WorldDailyTask } from './goals/WorldDailyTask';
import { groupTypes } from './goals/blockGroups';
import { useDailyTask, previewDaily } from './goals/useDailyTask';
import { playDailyApplause } from './blockSounds';
import { currentLocale } from '../i18n';
import { guardWorldWheel } from './wheelGuard';
import { WorldEngine, type Hover } from './engine';
import { WorldSync } from './sync';
import { WorldAdmin } from './WorldAdmin';
import { WorldIdeas } from './WorldIdeas';
import { IDEAS, type IdeaTab } from './ideas';
import { WorldTryPanel } from './WorldTryPanel';
import { WorldGuidePanel } from './WorldGuidePanel';
import { CommunityCard, WorldCommunityPanel, useCommunityIdea } from './WorldCommunity';
import { OFFER_HOME } from '../components/worldInvites';
import { useIdeasNotice, previewIdeas } from './worldNotices';
import { WorldLostNotice } from './WorldLostNotice';
import { WorldRecap } from './WorldRecap';
import { WorldPlantPicker } from './WorldPlantPicker';
import { WorldHomePanel } from './WorldHomePanel';
import { WorldPlaquePanel } from './WorldPlaquePanel';
import { WorldSignPanel } from './WorldSignPanel';
import { LetterAlbum } from './LetterAlbum';
import { WorldExplorer } from './WorldExplorer';
import type { GuideProject } from './guide';
import { WorldMiniMap } from './WorldMiniMap';
import { WorldReport } from './WorldReport';
import { PreviewHome, type HoverLine, type Target, type Opening, RECENT_KEY, DESTROY_KEY, DEBUG_PANEL, sameValue, ADMIN_KEY, INVITE_KEY, MAP_KEY, store, EMPTY_WALLET, NO_PROGRESS } from './worldPageConfig';
import { centreOfPlot, goHome, nextBuild } from './worldCamera';
import { toolPress } from './worldKeys';
import { useHotkeys } from '../hotkeys';
import { reloadForNewVersion } from '../lazyPage';
import { WorldBar } from './WorldBar';
import { WorldPalette } from './page/WorldPalette';
import { WorldBlockGrid } from './page/WorldBlockGrid';
import { WorldMonumentLabel } from './page/WorldMonumentLabel';
import { useCutaway, WorldCut } from './page/WorldCut';
import { WorldTip } from './page/WorldTip';
import { WorldOpening } from './page/WorldOpening';
import { GUEST_PRACTICE_BELOW, WorldGuestNote } from './page/WorldGuestNote';
import { WorldCornerTools } from './page/WorldCornerTools';
import { WorldUndo } from './page/WorldUndo';
import { useHelp, WorldHelp } from './page/WorldHelp';
import { WorldDestroyWarning, WorldFirstBlock } from './page/WorldWarnings';
import { HomeCard, ProjectList } from './page/WorldIdeasCards';
import { WorldNotice } from './page/WorldNotice';
import { WorldStatus } from './WorldStatus';
import { WorldCategories } from './WorldCategories';
import { WorldRecent } from './WorldRecent';
import { WorldViewTools } from './WorldViewTools';
import { useStageLayout } from './useStageLayout';
import { useWorldChanges } from './useWorldChanges';
import { useWorldPresence } from './page/useWorldPresence';
import { useSoundSwitch, useWorldAmbience } from './page/useWorldSound';
import { useViewSettings } from './page/useViewSettings';
import { useNotices } from './page/useNotices';
import { useWorldWallet } from './page/useWorldWallet';
import { useOwnLetters } from './page/useOwnLetters';
import { usePlotRefresh, useWorldPlots } from './page/useWorldPlots';
import { useTowerScreen } from './page/useTowerScreen';
import { useActivityNames, useSharedMonument } from './page/useSharedLand';
import { useWorldEngine } from './page/useWorldEngine';
import { useWorldKeys } from './page/useWorldKeys';
import { useBlockInHand } from './page/useBlockInHand';
import { useBlockTip, type BlockInfos } from './page/useBlockTip';
import { useWorldPointer } from './page/useWorldPointer';
import { useTrial } from './page/useTrial';
import { useKeptTry, useTryOnMap } from './page/useTryOnMap';
import { useGuideProjects } from './page/useGuideProjects';
import { useGuideReading } from './page/useGuideReading';
import { useSavedGoal } from './page/useSavedGoal';
import { openPracticeWindow, useWorldPractice } from './page/useWorldPractice';
import { useHomeSettings, useOwnHome } from './page/useOwnHome';
import { usePlanting, usePlantsOnMap } from './page/usePlanting';
import { usePalette } from './page/usePalette';
import { useAlbumHint } from './page/useAlbumHint';
import '../styles/08-world.css';

const practiceWindow = () => import('./WorldPractice');
const WorldPractice = lazy(() => practiceWindow().then((m) => ({ default: m.WorldPractice })));

/**
 * TypeWorld (D126): the shared building world. Points come from ordinary lessons; here they buy single blocks. This page is loaded only
 * when it is opened (its own bundle with Three.js), and it stops drawing and asking the server when it is closed or hidden.
 */

export function WorldPage({ onNavigate }: { onNavigate: (path: string) => void }) {
    const { t } = useTranslation();
    const { name: keyName } = useHotkeys();
    const host = useRef<HTMLDivElement>(null);
    const engineRef = useRef<WorldEngine | null>(null);
    const syncRef = useRef<WorldSync | null>(null);
    const [state, setState] = useState<WorldState | null>(null);
    const presence = useWorldPresence(engineRef);
    const { online, refreshCrowd } = presence;
    const [failed, setFailed] = useState<'webgl' | 'load' | null>(null);
    // the first opening, step by step: the state, then the map around the first view, then its drawing (share: the bar, 0..1)
    const [loading, setLoading] = useState<Opening | null>({ step: 'connect', share: 0.05 });
    /** the details of the blocks looked at, for callbacks that outlive a render (useBlockTip keeps it up to date) */
    const infosRef = useRef<BlockInfos>({});
    const stage = useRef<HTMLDivElement>(null);
    // the wheel over the map and the palette never scrolls the page (wheelGuard.ts)
    useEffect(() => guardWorldWheel(), []);
    const [recent, setRecent] = useState<string[]>(() => store.get<string[]>(RECENT_KEY, []).filter((id) => blockType(id)));
    const [hoverLine, setHoverLineState] = useState<HoverLine | null>(null);
    // the pointer moves many times a second: an unchanged line or price keeps the page as it is (no re-render of the whole World page)
    const setHoverLine = useCallback((v: typeof hoverLine) => setHoverLineState((p) => (sameValue(p, v) ? p : v)), []);
    const [pending, setPending] = useState<Target | null>(null);
    const { notice, show } = useNotices();
    const fmt = useCallback((n: number) => n.toLocaleString(currentLocale()), []);
    const [details, setDetails] = useState(false);
    const { help, setHelp, helpBox } = useHelp();
    const [touch] = useState(isTouchDevice);
    const [warnDestroy, setWarnDestroy] = useState(false);
    const { soundOn, soundRef, toggleSound } = useSoundSwitch();
    const wallets = useWorldWallet(setState);
    const { practising, setPractising, typingRef, lessons } = useWorldPractice(wallets, setState);
    const practiceButton = useRef<HTMLButtonElement>(null);
    const practise = () => {
        show(null);
        openPracticeWindow(practiceWindow, reloadForNewVersion, () => !engineRef.current, () => setPractising(true), () => show({ key: 'world.errors.NETWORK', tone: 'bad' }));
    };
    // D151: admin mode (administrators only): no points, land anywhere, blocks signed "admin"
    const [adminMode, setAdminModeState] = useState(() => store.get<boolean>(ADMIN_KEY, true));
    const setAdminMode = (on: boolean) => {
        store.set(ADMIN_KEY, on);
        setAdminModeState(on);
    };
    const adminOn = Boolean(state?.admin && adminMode);
    const viewer = useWorldViewer(state?.signedIn, lessons);
    const projectGoal = useProjectGoal(viewer);
    const [sharedBuild, setSharedBuild] = useState<boolean>();
    const daily = useDailyTask(state, viewer, adminOn, (block) => {
        engineRef.current?.playDailyCelebration(block);
        if (soundRef.current) playDailyApplause();
    }, sharedBuild);
    const [adminOpen, setAdminOpen] = useState(false);
    // D226: with the admin window open and no block chosen, a click on the map asks who removed blocks there
    const [adminPlace, setAdminPlace] = useState<{ x: number; z: number } | null>(null);
    const [ideasOpen, setIdeasOpen] = useState(false);
    const [recapVisible, setRecapVisible] = useState(false);
    const [featured, setFeatured] = useState<string>();
    const [offer] = useState(() => new URLSearchParams(location.search).get('example') === OFFER_HOME);
    useEffect(() => { if (!ideasOpen) setFeatured(undefined); }, [ideasOpen]);
    const [ideasTab, setIdeasTab] = useState<IdeaTab>('home');
    // The large welcome and its idle reminder share the original opt-out.
    const [inviteDismissed, setInviteDismissed] = useState(() => store.get<boolean>(INVITE_KEY, false));

    const [editedWorld, setEditedWorld] = useState(false);
    const directLink = useRef(false);
    const trial = useTrial(offer);
    const { tryTarget, tryPlan, tryingRef } = trial;
    // TG_013 stage 4: the account's own home (from the server)
    const [home, setHome] = useState<WorldHomeState | null>(null);
    const guides = useGuideProjects(state, home, viewer);
    const { projects, saveProjects, unfinishedHome, full, homeGuide, setHomeGuide, ordinaryGuide, guidedHome, guidePlan, guideSettings, setGuideSettings } = guides;
    useSavedGoal({ projectGoal, loading, home, setDraftState: trial.setDraftState, setIdeasTab, setIdeasOpen });
    const { homeKey, homeKeyRef, hasHome, cancelling, cancelChoice } = useOwnHome(engineRef, home, setHome, show);
    const cancelButton = home?.status === 'pending' && !home.expired ? (
                            <button className="btn" type="button" disabled={cancelling} onClick={() => void cancelChoice()}>
                                <i className="pi pi-times" aria-hidden="true" /> {t('world.home.cancelChoice')}
                            </button>
                        ) : undefined;
    const letters = useOwnLetters({ engineRef, state, home, show, fmt });
    const { albumHave, setAlbumHave, albumHaveRef, refreshOwnLetters } = letters;
    const plots = useWorldPlots({ engineRef, state, homeKeyRef, letters });
    const { refreshPlots } = plots;
    const { entryHome, setEntryHome, copyHomeLink, saveHomeSettings } = useHomeSettings(setHome, refreshPlots, show);
    // TG_013 stage 7: the home panel and the plaque being read
    const [homePanel, setHomePanel] = useState(false);
    const yard = useHomeProgress(home, viewer, loading ? null : engineRef.current, syncRef.current);
    const [plaqueKey, setPlaqueKey] = useState<string | null>(null);
    // D196: the name board whose text panel is open
    const [signId, setSignId] = useState<number | null>(null);
    // TG_014: the letter album (a modal book); the map rests under it
    const [albumOpen, setAlbumOpen] = useState(false);
    // the explorer's notebook (local statistics of what was seen, explorer.ts), a modal like the album
    const [explorerOpen, setExplorerOpen] = useState(false);
    useEffect(() => {
        engineRef.current?.setCovered(albumOpen || explorerOpen || practising);
    }, [albumOpen, explorerOpen, practising]);
    useWorldAmbience(engineRef, soundRef);
    const planting = usePlanting({ state, home, homeKey, setHome, show, refreshCrowd, refreshPlots });
    const goToPlot = (p: [number, number, number, number]) => {
        const engine = engineRef.current;
        const sync = syncRef.current;
        if (engine && sync) void goHome(engine, sync, centreOfPlot(p));
    };
    const resumeProject = (index: number | null) => {
        const items = projects.items.map((item, i): GuideProject => i === index
            ? { ...item, collapsed: false, mode: item.mode === 'hidden' ? 'missing' : item.mode } : item);
        saveProjects({ items, active: index });
        setHomeGuide({ ...homeGuide, hidden: index !== null, collapsed: false, mode: homeGuide.mode === 'hidden' ? 'missing' : homeGuide.mode });
        if (index === null && home?.plot) goToPlot(home.plot);
        if (index !== null) {
            const { x, z } = items[index]!.anchor;
            goToPlot([x, z, x, z]);
        }
        setIdeasOpen(false);
        setHomePanel(false);
    };
    const dismissInvite = () => {
        if (!previewWelcome) store.set(INVITE_KEY, true);
        setInviteDismissed(true);
    };
    const [earnClosed, setEarnClosed] = useState(false);
    const [reportOpen, setReportOpen] = useState(false);
    const signUnsaved = useRef(false);
    const reportSending = useRef(false);
    /** a click on the map beside a window that only shows something closes it and builds nothing; the panels used together with the map stay */
    const closeWindows = () => {
        setIdeasOpen(false);
        if (!reportSending.current) setReportOpen(false);
        setHomePanel(false);
        setPlaqueKey(null);
        if (!signUnsaved.current) setSignId(null);
    };
    // D153: the small map of the world; it redraws its frame when the view moves
    const [mapOpen, setMapOpenState] = useState(() => store.get<boolean>(MAP_KEY, false));
    const { cut, setCut, cutPanel, toggleCut } = useCutaway(engineRef);
    const setMapOpen = (on: boolean) => {
        store.set(MAP_KEY, on);
        setMapOpenState(on);
    };
    const [firstBlock, setFirstBlock] = useState(false);
    const debugEl = useRef<HTMLPreElement | null>(null);
    // D151: the price next to the pointer (with its multiplier)
    const [priceTag, setPriceTagState] = useState<{ text: string; bad: boolean } | null>(null);
    const setPriceTag = useCallback((v: typeof priceTag) => setPriceTagState((p) => (sameValue(p, v) ? p : v)), []);
    const tagEl = useRef<HTMLDivElement | null>(null);
    const cursor = useRef<{ x: number; y: number } | null>(null);

    const { mode, setMode, typeId, rot, setRot, live, lockOf, rareShort, release, choose, pick } = useBlockInHand({ state, setState, adminOn, ideasOpen, albumHaveRef, show, fmt });
    const inFlight = useRef(new Set<string>());
    const balanceNow = state?.wallet.balance ?? 0;
    const world = useWorldEngine({
        host, engineRef, syncRef, live, soundRef, presence, homeKeyRef, wallets, daily, restoreProject: guides.restoreProject, refreshPlots, onLetter: letters.onLetter, show,
        offer, directLink, debugEl, setState, setFailed, setLoading, openHomeIdeas: () => { setIdeasTab('home'); setIdeasOpen(true); },
    });
    const { collectReport, icons, mine, onHover, signLoader, subscribeMap } = world;

    const lastHover = useRef<Hover>(null);
    const shiftRef = useRef(false);
    const changes = useWorldChanges({
        albumHaveRef, cursor, daily, dismissInvite, engineRef, fmt, guidePlan, home, inFlight, infosRef, inviteDismissed, lastHover, live, lockOf, mine, onHover, ordinaryGuide, plotTrees: plots.plotTrees, projectBuild: guides.projectBuild, rareShort, refreshOwnLetters, refreshPlots, restoreProject: guides.restoreProject, setAlbumHave, setEditedWorld, setFirstBlock, setHome, setHoverLine, setPriceTag, setRecent, setState, setWarnDestroy, shiftRef, show, soundRef, syncRef, tryTarget, wallets,
    });

    const { act, isMine, placeTag, preview, takeBack, takeBackRef, targetOf, undo } = changes;
    const tryKeys = useRef({ rotate: () => {}, cancel: () => {}, nudge: (_dx: number, _dz: number) => {} });
    const keyActRef = useRef<(kind: 'build' | 'destroy') => void>(() => {});
    const { activityLayer } = useActivityNames(engineRef, world);
    const { monumentNow, monumentLabel } = useSharedMonument(engineRef, world);
    const tip = useBlockTip(stage, infosRef);
    const { tipId, infos } = tip;
    const tryOut = useTryOnMap({
        engineRef, syncRef, state, balanceNow, trial, guides, plots, isMine, onHover, lastHover, setHome, setIdeasOpen, setIdeasTab, show, onNavigate,
        clearPreview: () => {
            setPending(null);
            engineRef.current?.setGhost(null);
            setPriceTag(null);
            setHoverLine(null);
        },
    });
    tryKeys.current = { rotate: tryOut.rotateTry, cancel: tryOut.returnToIdeas, nudge: tryOut.nudgeTry };
    const guide = useGuideReading({
        engineRef, syncRef, guides, signedIn: state?.signedIn, balanceNow, trying: !!tryTarget, tryingRef, ideasOpen, inFlight, isMine, projectGoal,
        setPlantSpots: planting.setPlantSpots, pick, show, onPractice: practise,
    });
    const { guideActive, guideSeen, guideNext } = guide;
    // the planting step is open while the structure stands (the guide's last step): the map shows the valid cells and the chosen tree
    const plantOpen = guideActive && !ordinaryGuide && guideSeen?.next.kind === 'tree' && !!guidedHome;
    const { tapAt, tapped, treeTip } = useWorldPointer({
        engineRef, host, stage, state, live, soundRef, listeners: world, lastHover, cursor, tagEl, tip, home, plots, planting, plantOpen, tryingRef, tryOut, changes,
        adminOpen, pending, setPending, setAdminPlace, setPlaqueKey, setSignId, setHoverLine, show,
    });
    usePlantsOnMap(engineRef, plots, planting, plantOpen);
    useTowerScreen(engineRef, state, loading, failed);
    // D211: the community idea, on the map for everybody until it is finished or the person leaves it
    const community = useCommunityIdea(engineRef, (x, z) => syncRef.current?.isLoaded(chunkOf(x), chunkOf(z)) ?? false, Boolean(state && !loading && !failed));
    // D226: the task of the day offers the shared building only while there is one
    const sharing = community.loaded ? Boolean(community.idea) : undefined;
    useEffect(() => setSharedBuild(sharing), [sharing]);
    const showCommunity = () => {
        if (!community.idea) return;
        setIdeasOpen(false);
        community.setSettings({ collapsed: false });
        engineRef.current?.setView({ x: community.idea.x, z: community.idea.z });
    };
    useEffect(() => {
        if (!state?.signedIn) return;
        fetchWorldHome().then(setHome).catch(() => {});
    }, [state?.signedIn]);
    usePlotRefresh(plots.refreshPlots, state, loading, failed, homeKey);
    useKeptTry(engineRef, state, loading, failed, tryOut.startTry);

    // the preview follows a change of tool, block or rotation
    useEffect(() => {
        if (pending) {
            // a finger chooses the cell first: the block and the turn taken after the tap are the ones this cell gets
            const again = pending.kind === 'build' && mode === 'build' && typeId ? targetOf(tapped.current) : null;
            const now = again && !sameValue(again, pending) ? again : pending;
            if (now !== pending) setPending(now);
            preview(now);
        }
        // a block taken in hand after a tap draws no preview at the tapped cell
        else onHover.current(touch && typeId ? null : lastHover.current);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [mode, typeId, rot, state?.wallet.balance, infos, adminOn]);

    const { quality, setQuality, dragRotate, setDragRotate } = useViewSettings(engineRef, state, show);

    useWorldKeys({ engineRef, live, soundRef, tryingRef, tryKeys, keyActRef, takeBackRef, shiftRef, onHover, lastHover, setRot, setPending, setIdeasOpen, release, typingRef, onPractice: practise });
    const palette = usePalette({ daily, typeId, recent, world, release });
    const { category, filterBlocks, gridRef, group, name, paletteOpen, search, searchFor, setPaletteOpen, setSearch, shown, yardGroup } = palette;
    const selected = typeId ? blockType(typeId) : undefined;
    const wallet = state?.wallet ?? EMPTY_WALLET;
    const progress = state?.progress ?? NO_PROGRESS;
    // the block cards change only with the list, the choice, the pictures or the balance: not on every move of the pointer over the map
    const grid = useMemo(
        () => (
            <WorldBlockGrid box={gridRef} shown={shown} headings={!search && category !== 'all'} typeId={typeId} mode={mode} icons={icons} name={name} fmt={fmt}
                balance={wallet.balance} progress={progress} adminOn={adminOn} albumHave={albumHave} onPick={choose} />
        ),
        [shown, search, category, typeId, mode, icons, name, wallet.balance, progress, adminOn, fmt, t, albumHave],
    );
    const figures = state?.figures;
    const albumHint = useAlbumHint({ state, editedWorld, loading, failed, albumOpen });
    const guestRemaining = Math.max(0, WORLD_GUEST_BUILD_LIMIT - (state?.wallet.built ?? 0));
    const needsPoints = previewWelcome ? previewEarn : !wallet.built && wallet.balance < GUEST_PRACTICE_BELOW;
    /** without points it stands in the middle of the map, else over the tools */
    const welcome = (
        <WorldWelcome signedIn={!!state?.signedIn} earn={needsPoints} onEarnClosed={setEarnClosed} onPractice={practise} onDismiss={dismissInvite} onChoose={() => {
            dismissInvite();
            setIdeasTab('home');
            setIdeasOpen(true);
        }} />
    );
    // Ideas can be previewed even before the first points are earned.
    const homeInviteEligible = !previewIdeas && !PreviewHome && !previewDaily && (previewWelcome || (state?.canEdit && (state.mode !== 'read_only' || adminOn)
        && (state.signedIn ? !!home && (home.status === 'none' || home.expired) : guestRemaining > 0)
        && !editedWorld && !inviteDismissed && !directLink.current))
        && !full && !ordinaryGuide
        && !loading && !failed && !firstBlock && !notice && !ideasOpen && !warnDestroy
        && !tryTarget && !typeId && mode !== 'destroy' && !homePanel && !plaqueKey && signId === null && !adminOpen && !reportOpen && !albumOpen;

    const ideasBusy = !!(loading || failed || firstBlock || warnDestroy || ideasOpen || tryTarget || typeId
        || mode === 'destroy' || homePanel || plaqueKey || signId !== null || adminOpen || reportOpen || albumOpen || guideActive
        || recapVisible || practising || help || details || directLink.current);
    useIdeasNotice(home?.status === 'completed' && !home.expired ? home.key : undefined,
        ideasBusy || !!notice, ideasOpen, !!notice?.idea, idea => show({
            key: 'world.hints.ideas', tone: 'info', idea: idea.id, values: { name: t('world.ideas.items.' + idea.id + '.name') },
        }));
    useEffect(() => {
        if (ideasBusy && notice?.idea) show(null);
    }, [ideasBusy, notice, show]);

    // the first switch to destroying explains its price and limit once
    const toDestroy = () => {
        setMode('destroy');
        if (!store.get<boolean>(DESTROY_KEY, false)) setWarnDestroy(true);
    };
    /** the B and X keys: the tool is switched first; with the tool already in hand the change is made where the pointer is */
    keyActRef.current = (kind) => {
        // picked afresh, as a click does: the last change may have put a block under the pointer or taken one away
        const target = pending ?? targetOf(engineRef.current?.pointed() ?? null);
        const press = toolPress(kind, { mode, asking: warnDestroy, target: target?.kind });
        if (press === 'none') return;
        setPending(null);
        if (press === 'act') void act(target!);
        else if (kind === 'build') setMode('build');
        else toDestroy();
    };
    const findHomeBlock = (id: Suggestion) => {
        if (home?.plot && !PreviewHome) goToPlot(home.plot);
        setHomePanel(false);
        // one block: its name goes into the search; a group of blocks filters as before
        const ids = groupTypes(id);
        if (ids.length === 1) searchFor(t(`worldBlocks.${ids[0]}`));
        else filterBlocks(null, id);
    };

    const centre = () => engineRef.current?.setView({ x: 0, z: 0 });
    const buildShown = useRef<{ x: number; z: number } | null>(null);
    const buildLoading = useRef(false);
    /** D218, D273: to the newest buildings of the world in turn (the server leaves out a lone block and keeps the places apart) */
    const lastBuild = async () => {
        const engine = engineRef.current;
        const sync = syncRef.current;
        if (!engine || !sync || buildLoading.current) return;
        buildLoading.current = true;
        try {
            const newest = await fetchWorldLastBuild();
            // an answer kept from before the update has one place
            const at = newest && nextBuild([newest, ...(newest.others ?? [])], buildShown.current);
            if (at) {
                buildShown.current = at;
                await goHome(engine, sync, [at.x, at.z]);
            } else show({ key: 'world.lastBuildNone', tone: 'info' });
        } catch {
            show({ key: 'world.errors.NETWORK', tone: 'bad' });
        } finally {
            buildLoading.current = false;
        }
    };

    /** from the card of the community build in the lesson window: back to the map, at the build or at the person's own block (framed in gold) */
    const lookAt = ({ x, z, y }: { x: number; z: number; y?: number }) => {
        setPractising(false);
        const engine = engineRef.current;
        const sync = syncRef.current;
        if (engine && sync) void goHome(engine, sync, [x, z]).then(() => { if (y !== undefined) engine.mark({ x, y, z }); });
    };

    useStageLayout(stage, failed !== 'webgl');
    /** a mouse press on a tool or a block takes no focus: the next key would otherwise frame it as if it were chosen twice (Tab still does) */
    const keepFocusOff = (e: ReactMouseEvent) => {
        const button = e.target instanceof Element ? e.target.closest('button') : null;
        if (!button?.closest('.world-palette, .world-tools, .world-admin-tools')) return;
        e.preventDefault();
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    };

    if (failed === 'webgl') {
        return (
            <section className="card world-fallback" data-testid="world-no-webgl">
                <h2>{t('world.title')}</h2>
                <p className="muted">{t('world.noWebgl')}</p>
                <p>
                    <button type="button" className="btn btn-primary" onClick={() => onNavigate('/')}>
                        {t('world.toPractice')}
                    </button>
                </p>
            </section>
        );
    }

    return (
        <section className="world" data-testid="world" onMouseDown={keepFocusOff} inert={practising}>
            {practising && (
                <Suspense fallback={null}>
                    <WorldPractice button={practiceButton} balance={wallet.balance} fmt={fmt} onClose={() => setPractising(false)} onLook={lookAt} onNavigate={onNavigate} />
                </Suspense>
            )}
            <WorldBar figures={figures} online={online} wallet={wallet} fmt={fmt} details={details} onToggleDetails={() => setDetails((v) => !v)} practiceKey={keyName('world', 'practice')} practiceButton={practiceButton} onPractice={practise} />

            <div className={`world-main${paletteOpen ? '' : ' world-main-wide'}`}>
                <WorldPalette mode={mode} open={paletteOpen} onBuild={() => setMode('build')} onDestroy={toDestroy} onToggle={() => setPaletteOpen((v) => !v)}>
                    {paletteOpen && (
                        <>
                            {yardGroup ? (
                                <button type="button" className="btn btn-sm world-task-filter" onClick={() => filterBlocks(null)}>
                                    {t(suggestionKey(yardGroup))} <i className="pi pi-times" aria-hidden="true" />
                                </button>
                            ) : !loading && !failed && !previewWelcome && !PreviewHome && (!full || group) && (
                                <WorldDailyTask daily={daily} filtered={!!group}
                                    find={() => (daily.task!.rule.group === 'community' ? showCommunity() : filterBlocks(group ? null : daily.task!.rule.group))} />
                            )}
                            <input
                                className="world-search"
                                type="search"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder={t('world.search')}
                                aria-label={t('world.search')}
                            />
                            {!group && <WorldCategories category={category} searching={!!search} onPick={palette.pickTab} />}
                            {!group && recent.length > 0 && !search && (
                                <WorldRecent ids={recent} chosen={mode === 'build' ? typeId : null} icons={icons} name={name} onPick={choose} />
                            )}
                            {grid}
                        </>
                    )}
                </WorldPalette>

                <div className="world-stage" ref={stage}>
                    <div className="world-activity" ref={activityLayer} aria-hidden="true" />
                    {monumentNow && (
                        <WorldMonumentLabel monument={monumentNow} label={monumentLabel} />
                    )}
                    <div
                        ref={host}
                        onPointerDownCapture={(e) => { tapAt.current = { x: e.clientX, y: e.clientY }; }}
                        className={`world-view${mode === 'destroy' ? ' destroying' : mode === 'build' && !typeId ? ' looking' : ''}`}
                        role="application"
                        aria-label={t('world.viewLabel')}
                    />
                    {/* on a touch screen the map takes every drag: these side strips scroll the page instead */}
                    <div className="world-scroll-edge world-scroll-edge-left" aria-hidden="true" onClick={closeWindows} />
                    <div className="world-scroll-edge world-scroll-edge-right" aria-hidden="true" onClick={closeWindows} />
                    {((ideasOpen && engineRef.current) || reportOpen || (homePanel && hasHome && home?.plot) || plaqueKey || signId !== null) && <div className="world-ideas-backdrop" aria-hidden="true" onClick={closeWindows} />}
                    {cut && (
                        <WorldCut cut={cut} setCut={setCut} panel={cutPanel} />
                    )}
                    {mapOpen && state && engineRef.current && <WorldMiniMap engine={engineRef.current} subscribe={subscribeMap} onClose={() => setMapOpen(false)} homeAt={home && hasHome && home.plot ? centreOfPlot(home.plot) : null} />}
                    {/* the block's details come a moment later: nothing is shown until then (a "Loading" here blinked at every stop of the view) */}
                    {(treeTip || (tipId !== null && infos[tipId])) && (
                        <WorldTip tree={treeTip} info={tipId === null ? undefined : infos[tipId]} box={tip.tipEl} place={tip.placeTip} />
                    )}
                    {priceTag && (
                        <div
                            className={`world-price-tag${priceTag.bad ? ' bad' : ''}`}
                            aria-hidden="true"
                            ref={(el) => {
                                tagEl.current = el;
                                if (el) placeTag(el);
                            }}
                        >
                            <i className="pi pi-star-fill" /> {priceTag.text}
                        </div>
                    )}
                    {DEBUG_PANEL && <pre className="world-debug" ref={debugEl} />}
                    {loading && !failed && (
                        <WorldOpening loading={loading} />
                    )}
                    {failed === 'load' && <div className="world-overlay">{t('world.errors.NETWORK')}</div>}
                    {state && state.figures.land === 0 && <div className="world-empty">{t('world.empty')}</div>}
                    {state && !state.signedIn && (
                        <WorldGuestNote remaining={guestRemaining} wallet={wallet} fmt={fmt} onPractice={practise} onNavigate={onNavigate} />
                    )}
                    {state?.blocked && (
                        <div className="world-guest world-banned" role="status">
                            <i className="pi pi-ban" aria-hidden="true" /> <span>{t('world.banned')}</span>
                        </div>
                    )}
                    <WorldCornerTools
                        albumHint={albumHint.active}
                        onAlbum={() => {
                            albumHint.seen();
                            setAlbumOpen(true);
                        }}
                        onExplorer={() => setExplorerOpen(true)}
                        admin={!!state?.admin}
                        adminMode={adminMode}
                        onAdminMode={() => setAdminMode(!adminMode)}
                        adminOpen={adminOpen}
                        onAdmin={() => setAdminOpen((v) => !v)}
                    />
                    {homeInviteEligible && needsPoints && welcome}
                    <div className="world-tools" data-world-invite-anchor="">
                        {homeInviteEligible && !needsPoints && welcome}
                    {undo && (
                        <WorldUndo undo={undo} onUndo={() => void takeBack()} />
                    )}
                    <div className="world-tool-group">
                        <button type="button" className="btn world-ideas-main" onClick={() => {
                                if (!ideasOpen) setIdeasTab(hasHome ? 'simple' : 'home');
                                setIdeasOpen((v) => !v);
                            }} aria-expanded={ideasOpen} title={t('world.ideas.title')}>
                            <i className="pi pi-lightbulb" aria-hidden="true" /> <span className="world-tool-label">{t('world.ideas.button')}</span>
                        </button>
                        {home && hasHome && (
                            <button type="button" className="btn" onClick={() => setHomePanel((v) => !v)} aria-expanded={homePanel} title={t('world.myHome.title')}>
                                <i className="pi pi-home" aria-hidden="true" /> <span className="world-tool-label">{t('world.myHome.button')}</span>
                            </button>
                        )}
                        {mode === 'build' && selected?.rotatable && (
                            <button type="button" className="btn" onClick={() => setRot((v) => (v + 1) % 4)} title={t('world.rotateHint', { key: keyName('world', 'rotate') })}>
                                <i className="pi pi-turn-block" aria-hidden="true" /> <span className="world-tool-label">{t('world.rotate')}</span>
                            </button>
                        )}
                    </div>
                    <WorldViewTools dragRotate={dragRotate} onDragRotate={() => setDragRotate((v) => !v)} onCentre={centre} onLastBuild={() => void lastBuild()}
                        cut={!!cut} onCut={toggleCut} mapOpen={mapOpen} onMap={() => setMapOpen(!mapOpen)}
                        quality={quality} onQuality={() => setQuality(quality === 'beautiful' ? 'simple' : 'beautiful')} soundOn={soundOn} onSound={toggleSound}
                        reportOpen={reportOpen} onReport={() => setReportOpen((v) => !v)} help={help} onHelp={() => setHelp((v) => !v)} />
                    </div>
                    {help && (
                        <WorldHelp touch={touch} box={helpBox} />
                    )}
                    {warnDestroy && (
                        <WorldDestroyWarning
                            limit={state?.foreignDestroyLimit ?? 5}
                            solid={state?.solidDestroyLimit ?? 1}
                            onAccept={() => {
                                store.set(DESTROY_KEY, true);
                                setWarnDestroy(false);
                            }}
                            onCancel={() => {
                                setWarnDestroy(false);
                                setMode('build');
                            }}
                        />
                    )}
                    {adminOpen && state?.admin && <WorldAdmin place={adminPlace} onChanged={() => void syncRef.current?.poll().catch(() => {})} onClose={() => { setAdminOpen(false); setAdminPlace(null); }} />}
                    {reportOpen && <WorldReport collect={collectReport} sending={reportSending} onClose={() => setReportOpen(false)} />}
                    {ideasOpen && engineRef.current && <WorldIdeas goal={projectGoal} featured={featured}
                        communityCard={(tab) => (community.known && tab !== 'home' && (!community.known.optedOut || tab === 'complex') ? <CommunityCard community={community} onShow={showCommunity} /> : null)}
                        projects={(projects.items.length > 0 || unfinishedHome) && (
                            <ProjectList projects={projects.items} home={unfinishedHome} onResume={resumeProject} onRemove={guides.removeProject} />
                        )}
                        cancelChoice={cancelButton}
                        homeCard={
                            home && hasHome && home.plot ? (
                                <HomeCard home={home} engine={engineRef.current}
                                    onGo={() => { goToPlot(home.plot!); setIdeasOpen(false); }}
                                    onContinue={() => { resumeProject(null); }}
                                    onSettings={() => { setHomePanel(true); setIdeasOpen(false); }} />
                            ) : undefined
                        }
                        key={ideasTab} engine={engineRef.current} initialTab={ideasTab} recipe={trial.draft} onRecipe={trial.setDraft} onTry={(target) => tryOut.startTry(target)} onClose={() => setIdeasOpen(false)} />}
                    {/* TG_013 stage 8: never on a shared link's visit (the next ordinary visit offers it) */}
                    {!directLink.current && (
                        <WorldRecap
                            onVisible={setRecapVisible}
                            engine={() => engineRef.current}
                            ready={Boolean(state && !loading && !failed)}
                            revision={() => syncRef.current?.since ?? state?.revision ?? 0}
                            busy={practising || !!notice?.idea || (homeInviteEligible && !(needsPoints && earnClosed)) || firstBlock || ideasOpen || warnDestroy || Boolean(tryTarget) || Boolean(typeId) || mode === 'destroy' || homePanel || plaqueKey !== null}
                            ensure={(keys) => syncRef.current?.ensure(keys) ?? Promise.resolve()}
                            host={host.current}
                        />
                    )}
                    {state?.signedIn && viewer && !loading && !failed && !previewDaily && !PreviewHome && !recapVisible && !ideasOpen && !tryTarget && !warnDestroy && !firstBlock && !adminOpen && (
                        <WorldLostNotice
                            key={viewer}
                            viewer={viewer}
                            onShow={(x, z) => engineRef.current?.setView({ x, z })}
                            onRestored={() => void syncRef.current?.poll().catch(() => {})}
                        />
                    )}
                    {firstBlock && (
                        <WorldFirstBlock onClose={() => setFirstBlock(false)} />
                    )}
                    {explorerOpen && <WorldExplorer onClose={() => setExplorerOpen(false)} />}
                    {albumOpen && (
                        <LetterAlbum
                            onClose={() => setAlbumOpen(false)}
                            onBuildHome={() => {
                                setAlbumOpen(false);
                                setIdeasTab('home');
                                setIdeasOpen(true);
                            }}
                            onRare={() => {
                                setAlbumOpen(false);
                                palette.openTab('rare');
                                refreshOwnLetters.current();
                            }}
                        />
                    )}
                    {/* the side panels stack upwards from the bottom left; closing one lets those above it move down */}
                    <div className="world-left-stack">
                    {PreviewHome && !loading && !ideasOpen && (
                        <Suspense fallback={null}><PreviewHome find={findHomeBlock} /></Suspense>
                    )}
                    {home?.status === 'building' && home.progress && !guideActive && !homePanel && (() => {
                        const left = home.progress.structure.total - home.progress.structure.done + home.progress.land.total - home.progress.land.done;
                        return left > 0 ? (
                            <button type="button" className="btn world-home-chip" onClick={() => resumeProject(null)}>
                                <i className="pi pi-home" aria-hidden="true" /> {t('world.myHome.unfinished', { n: left })}
                            </button>
                        ) : null;
                    })()}
                    {homePanel && home && hasHome && home.plot && (
                        <WorldHomePanel
                            home={home}
                            engine={engineRef.current}
                            suggestions={home.status === 'completed' && yard.identity && yard.plot !== 'done' && (
                                <HomeSuggestions key={yard.identity} identity={yard.identity} plot={yard.plot} find={findHomeBlock} />
                            )}
                            entryHome={entryHome}
                            guideHidden={homeGuide.hidden || Boolean(ordinaryGuide)}
                            onGo={() => {
                                goToPlot(home.plot!);
                                setHomePanel(false);
                            }}
                            onContinue={() => {
                                resumeProject(null);
                            }}
                            onEntry={setEntryHome}
                            onSave={saveHomeSettings}
                            onCopy={() => home.key && copyHomeLink(home.key)}
                            onClose={() => setHomePanel(false)}
                        />
                    )}
                    {signId !== null && <WorldSignPanel id={signId} unsaved={signUnsaved} onSaved={(id, text) => signLoader.current?.set(id, text)} onClose={() => setSignId(null)} />}
                    {plaqueKey && <WorldPlaquePanel homeKey={plaqueKey} onGo={(p) => goToPlot(p.plot)} onCopy={copyHomeLink} onClose={() => setPlaqueKey(null)} />}
                    {!ideasOpen && !tryTarget && <WorldCommunityPanel community={community} engine={engineRef.current} onPick={pick} onMaterial={searchFor} />}
                    {guideActive && guidePlan && guideSeen && (
                        <WorldGuidePanel
                            plan={guidePlan}
                            basePlan={guides.guideBasePlan ?? undefined}
                            view={guideSeen}
                            next={guideNext ?? guideSeen.next}
                            turn={guide.guideChoice.at}
                            onAnother={guide.guideChoice.another}
                            mode={guideSettings.mode}
                            collapsed={guideSettings.collapsed}
                            home={!ordinaryGuide}
                            balance={balanceNow}
                            palette={ordinaryGuide?.palette ?? {}}
                            milestone={guide.milestone}
                            name={(id) => t(`worldBlocks.${id}`)}
                            onMode={(mode) => setGuideSettings({ mode })}
                            onLayer={(layer) => setGuideSettings({ layer })}
                            onCollapse={() => setGuideSettings({ collapsed: !guideSettings.collapsed })}
                            onClose={() => {
                                if (ordinaryGuide) saveProjects({ ...projects, active: null });
                                setHomeGuide({ ...homeGuide, hidden: true });
                            }}
                            onShow={guide.showNext}
                            onShowWrong={guide.showWrong}
                            onPalette={ordinaryGuide ? (from, to) => {
                                // keyed by the idea's own material; choosing it again clears the swap
                                const palette = { ...ordinaryGuide.palette };
                                if (to === from) delete palette[from];
                                else palette[from] = to;
                                guides.setGuide({ ...ordinaryGuide, palette });
                            } : undefined}
                            onPractise={guide.practiseFromGuide}
                            onDismissMilestone={() => guide.setMilestone(false)}
                            onMaterial={searchFor}
                            extra={
                                plantOpen ? (
                                    <WorldPlantPicker
                                        pending={home?.status === 'pending' && !state?.admin}
                                        species={planting.plantSpecies}
                                        cell={planting.plantCell}
                                        spots={planting.plantSpots}
                                        busy={planting.planting}
                                        onSpecies={planting.setPlantSpecies}
                                        onCell={planting.setPlantCell}
                                        onPlant={() => void planting.plantHere()}
                                    />
                                ) : !ordinaryGuide ? cancelButton : undefined
                            }
                        />
                    )}
                    </div>
                    {tryTarget && tryPlan && (
                        <WorldTryPanel
                            plan={tryPlan}
                            report={trial.tryReport}
                            balance={balanceNow}
                            signedIn={Boolean(state?.signedIn)}
                            name={(id) => t(`worldBlocks.${id}`)}
                            onRotate={tryOut.rotateTry}
                            pinned={trial.pinned}
                            onCancel={tryOut.returnToIdeas}
                            onNudge={tryOut.nudgeTry}
                            onSignIn={tryOut.signInFromTry}
                            onStart={tryTarget.kind === 'home' && (home?.expired || (home?.status !== 'building' && home?.status !== 'completed')) ? tryOut.startHere : undefined}
                            starting={tryOut.starting}
                            full={tryTarget.kind === 'home' ? projects.items.length >= 2 : full}
                            onGuide={state?.signedIn && tryTarget.kind === 'idea' ? tryOut.guideFromTry : undefined}
                        />
                    )}
                    {notice && (
                        <WorldNotice
                            notice={notice}
                            onIdea={(id) => {
                                const project = IDEAS.find(i => i.id === id);
                                if (project) {
                                    setFeatured(project.id);
                                    setIdeasTab(project.effort);
                                    setIdeasOpen(true);
                                }
                                show(null);
                            }}
                            onPractice={practise}
                            onNavigate={onNavigate}
                            onClose={() => show(null)}
                        />
                    )}
                </div>
            </div>

            <WorldStatus mode={mode} typeId={typeId} selected={selected} icon={typeId ? icons[typeId] : undefined} name={name} fmt={fmt} rot={rot}
                pending={pending} hoverLine={hoverLine} dragRotate={dragRotate}
                onConfirm={() => { const p = pending; setPending(null); if (p) void act(p); }}
                onCancel={() => { setPending(null); engineRef.current?.setGhost(null); }} />
        </section>
    );
}
