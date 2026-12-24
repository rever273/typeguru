import { WorldWelcome, previewWelcome } from './WorldWelcome';
import { Fragment, Suspense, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { isTouchDevice } from '../components/touchTyping';
import type { CommunityLand, CommunityStatus, WorldBlockInfo, WorldChanges, WorldFigures, WorldHomeState, WorldLetters, WorldState, WorldWallet } from '@typeguru/contracts';
import {
    PALETTE_GROUPS,
    BLOCK_TYPES,
    WORLD_GUEST_BUILD_LIMIT,
    blockType,
    chunkOf,
    defaultRecipe,
    isSpecial,
    isUnlocked,
    letterPayment,
    randomRecipe,
    plotOf,
    planHome,
    treeStage,
    TREE_STAGE_CHARS,
    upgradeRecipe,
    recipeProblem,
    seededRandom,
    wallBehind,
    WORLD,
    type PaletteTab,
    type HomeRecipe,
    type LetterPrice,
    type UnlockProgress,
} from '@typeguru/core';
import { cancelWorldHome, reportHomeVisit, fetchWorldLastBuild, fetchWorldLetters, collectWorldLetter, ApiRequestError, plantWorldTree, fetchHomePlaque, saveWorldHomeSettings, fetchWorldHome, fetchWorldHomes, startWorldHome, fetchCommunity, fetchCommunityLand, fetchSettings, fetchWorldBlock, fetchWorldSignTexts, fetchWorldChanges, fetchWorldChunks, fetchWorldTile, keptWorldTile, fetchWorldTileIndex, fetchWorldState, worldBuildCelebration, worldPresence } from '../api';
import { playGreeting } from '../practiceSounds';
import { useProjectGoal, useWorldViewer } from './goals/projectGoal';
import { HomeSuggestions, useHomeProgress, suggestionKey } from './goals/HomeSuggestionsPanel';
import type { Suggestion } from './goals/homeThemes';
import { WorldDailyTask } from './goals/WorldDailyTask';
import { groupTypes, matchesGroup, type BlockGroup } from './goals/blockGroups';
import { useDailyTask, previewDaily } from './goals/useDailyTask';
import { playBlockSound, playDailyApplause } from './blockSounds';
import { currentLocale } from '../i18n';
import { CARE, TOWER, TOWER_METRICS, isNameBoard } from '@typeguru/core';
import { refreshTower, towerSnapshot } from './towerFeed';
import { interactionOf } from './interactions';
import { guardWorldWheel } from './wheelGuard';
import { mailboxFacts, mailboxFactFor } from './mailboxFacts';
import { WorldEngine, type CameraView, type Hover } from './engine';
import { lockShort, lockText } from './locks';
import { isPendingId, WorldSync, type TileKey } from './sync';
import { ViewLoader } from './viewLoader';
import { WorldAdmin } from './WorldAdmin';
import { WorldIdeas } from './WorldIdeas';
import { IDEAS, type IdeaTab } from './ideas';
import { centreOf, evaluateFit, homeTry, ideaTry, liftOf, standLevel, type FitReport, type FitWorld, type PlanAnchor, type TryPlan } from './homeFit';
import { WorldTryPanel } from './WorldTryPanel';
import { WorldGuidePanel } from './WorldGuidePanel';
import { CommunityCard, WorldCommunityPanel, useCommunityIdea } from './WorldCommunity';
import { inShared, setSharedLand } from './communityView';
import { OFFER_HOME } from '../components/worldInvites';
import { useIdeasNotice, previewIdeas } from './worldNotices';
import { WorldLostNotice } from './WorldLostNotice';
import { WorldRecap } from './WorldRecap';
import { WorldPlantPicker, type PlantSpot } from './WorldPlantPicker';
import { CompletedHomePicture, WorldHomePanel } from './WorldHomePanel';
import { WorldPlaquePanel } from './WorldPlaquePanel';
import { WorldSignPanel } from './WorldSignPanel';
import { SignTextLoader } from './signTexts';
import { LetterAlbum } from './LetterAlbum';
import { WorldExplorer } from './WorldExplorer';
import { explorer } from './explorer';
import { letterWords, typedWord, WORD_BUFFER, type LetterWord } from './letterWords';
import { playClickSound, playLifeSound, playWordSound, setWorldSoundSink, WorldAmbience } from './worldSounds';
import type { DropHome } from './letterDrops';
import { TREE_CLEAR_HEIGHT, type TreeSpecies } from '@typeguru/core';
import { applyPalette, guideView, type GuideMode, type GuideProject, type GuideView } from './guide';
import { WorldMiniMap } from './WorldMiniMap';
import { useNextChoice } from './nextBlocks';
import { buildReport, RequestLog } from './perfReport';
import { WorldReport } from './WorldReport';
import { visitDay } from './walkers';
import { PreviewHome, type HoverLine, type LiveView, type Mode, type Target, type Notice, CAMERA_KEY, TILES_KEY, HOME_AT_KEY, HOME_TILES_KEY, OPENING_MS, RECENT_KEY, DESTROY_KEY, DRAG_KEY, SOUND_KEY, QUALITY_KEY, DEBUG_PANEL, sameValue, ADMIN_KEY, ALBUM_HINT_PREFIX, ALBUM_HINT_MS, INVITE_KEY, DRAFT_KEY, TRY_KEY, GUIDE_KEY, GUIDE_HOME_KEY, GUIDE_BACK_KEY, ENTRY_KEY, type TryTarget, MAP_KEY, store, requestId, seedOf, SUB_ORDER, HELP_MOUSE, HELP_TOUCH, EMPTY_WALLET, NO_PROGRESS } from './worldPageConfig';
import { nextIcon, type IconWish } from './iconOrder';
import { centreOfPlot, earlyOpening, goCoast, goHome, homeAnswer, openingView, savedTurn } from './worldCamera';
import { toolOf, toolPress, worldKey } from './worldKeys';
import { WorldBar } from './WorldBar';
import { WorldStatus } from './WorldStatus';
import { WorldCategories } from './WorldCategories';
import { WorldRecent } from './WorldRecent';
import { WorldViewTools } from './WorldViewTools';
import { useStageLayout } from './useStageLayout';
import { useWorldChanges } from './useWorldChanges';
import '../styles/08-world.css';

/**
 * TypeWorld (D126): the shared building world. Points come from ordinary lessons; here they buy single blocks. This page is loaded only
 * when it is opened (its own bundle with Three.js), and it stops drawing and asking the server when it is closed or hidden.
 */


/** owner (2026-12-19): a guest with fewer points than this is sent to practise first instead of being shown the placements left */
const GUEST_PRACTICE_BELOW = 20;

export function WorldPage({ onNavigate }: { onNavigate: (path: string) => void }) {
    const { t } = useTranslation();
    const host = useRef<HTMLDivElement>(null);
    const engineRef = useRef<WorldEngine | null>(null);
    const syncRef = useRef<WorldSync | null>(null);
    // D157: the timings of recent world requests and the opening time, for a lag report (kept in the page, sent only from its button)
    const requestLog = useRef<RequestLog | null>(null);
    const openedAt = useRef(performance.now());
    const [state, setState] = useState<WorldState | null>(null);
    // people online: a heartbeat of this open page once a minute while the tab is visible. The id is random, kept only in this
    // tab's sessionStorage so a reload is the same page (not a second one for 150 seconds); its last two hex digits are the look code
    const [online, setOnline] = useState<number | null>(null);
    const refreshCrowd = useRef<() => void>(() => {});
    const onlineRef = useRef<Awaited<ReturnType<typeof worldPresence>>>({ online: 0 });
    const recordHomeVisit = useRef<(key: string) => void>(() => {});
    useEffect(() => {
        const look = (seedOf() % 100).toString(16).padStart(2, '0');
        let kept: string | null = null;
        try { kept = sessionStorage.getItem('tg_world_viewer'); } catch { /* storage off */ }
        const viewer = kept && /^[0-9a-f]{24}$/.test(kept.slice(0, 24)) && kept.length === 26 ? kept.slice(0, 24) + look
            : Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('') + look;
        try { sessionStorage.setItem('tg_world_viewer', viewer); } catch { /* storage off */ }
        let off = false;
        const visits = new Map<string, { day: number; attempts: number; sending: boolean }>();
        const sendVisit = async (key: string, visit: { day: number; attempts: number; sending: boolean }, afterHeartbeat: boolean) => {
            if (visit.sending) return;
            if (visit.day !== visitDay(Date.now())) {
                visits.delete(key);
                return;
            }
            visit.sending = true;
            visit.attempts++;
            try {
                const result = await reportHomeVisit(key, viewer);
                if ((result.counted || afterHeartbeat) && visits.get(key) === visit) visits.delete(key);
            } catch {
                if (visit.attempts >= 3 && visits.get(key) === visit) visits.delete(key);
            } finally {
                visit.sending = false;
            }
        };
        recordHomeVisit.current = (key) => {
            const visit = { day: visitDay(Date.now()), attempts: 0, sending: false };
            visits.set(key, visit);
            void sendVisit(key, visit, false);
        };
        const clearVisits = () => visits.clear();
        const beat = () => {
            if (document.visibilityState === 'hidden') return;
            worldPresence(viewer).then((r) => {
                if (off) return;
                onlineRef.current = r;
                engineRef.current?.setOnline(r);
                setOnline(r.online);
                for (const [key, visit] of visits) void sendVisit(key, visit, true);
            }).catch(() => {});
        };
        refreshCrowd.current = beat;
        beat();
        const timer = window.setInterval(beat, 60_000);
        document.addEventListener('visibilitychange', beat);
        window.addEventListener('tg:auth', clearVisits);
        return () => {
            off = true;
            clearVisits();
            recordHomeVisit.current = () => {};
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', beat);
            window.removeEventListener('tg:auth', clearVisits);
        };
    }, []);
    const [failed, setFailed] = useState<'webgl' | 'load' | null>(null);
    // the first opening, step by step: the state, then the map around the first view, then its drawing (share: the bar, 0..1)
    const [loading, setLoading] = useState<{ step: 'connect' | 'map' | 'draw'; share: number } | null>({ step: 'connect', share: 0.05 });
    const [mode, setMode] = useState<Mode>('build');
    // no block is chosen at first: the cursor only looks around (D133); a click on the chosen card lets go of it again
    const [typeId, setTypeId] = useState<string | null>(null);
    // the block under the cursor: who built it and when (fetched after a short pause, once per block)
    const [tipId, setTipId] = useState<number | null>(null);
    const tipPos = useRef({ x: 0, y: 0 });
    const tipEl = useRef<HTMLDivElement | null>(null);
    const [infos, setInfos] = useState<Record<number, WorldBlockInfo | 'gone'>>({});
    const infosRef = useRef(infos);
    infosRef.current = infos;
    const stage = useRef<HTMLDivElement>(null);
    // the wheel over the map and the palette never scrolls the page (wheelGuard.ts)
    useEffect(() => guardWorldWheel(), []);
    const asked = useRef(new Set<number>());
    const [rot, setRot] = useState(0);
    const [category, setCategory] = useState<PaletteTab | 'all'>('terrain');
    const [search, setSearch] = useState('');
    const [recent, setRecent] = useState<string[]>(() => store.get<string[]>(RECENT_KEY, []).filter((id) => blockType(id)));
    const [icons, setIcons] = useState<Record<string, string>>({});
    const [hoverLine, setHoverLineState] = useState<HoverLine | null>(null);
    // the pointer moves many times a second: an unchanged line or price keeps the page as it is (no re-render of the whole World page)
    const setHoverLine = useCallback((v: typeof hoverLine) => setHoverLineState((p) => (sameValue(p, v) ? p : v)), []);
    const [pending, setPending] = useState<Target | null>(null);
    const [notice, setNotice] = useState<Notice | null>(null);
    const [details, setDetails] = useState(false);
    const [help, setHelp] = useState(false);
    const helpBox = useRef<HTMLDivElement>(null);
    // the controls list goes away with a press of any other button of the page (its own button closes it by itself)
    useEffect(() => {
        if (!help) return;
        const away = (e: MouseEvent) => {
            const button = e.target instanceof Element ? e.target.closest('button, a, [role="button"]') : null;
            if (button && !button.hasAttribute('data-world-help') && !helpBox.current?.contains(button)) setHelp(false);
        };
        document.addEventListener('click', away, true);
        return () => document.removeEventListener('click', away, true);
    }, [help]);
    const [touch] = useState(isTouchDevice);
    const [warnDestroy, setWarnDestroy] = useState(false);
    const [paletteOpen, setPaletteOpen] = useState(true);
    const iconWish = useRef<IconWish>({ first: [], list: [] });
    /** the block cards on the screen now: their pictures are drawn first */
    const cardsInView = useRef(new Set<string>());
    const gridRef = useRef<HTMLDivElement>(null);
    const wakeIcons = useRef<() => void>(() => {});
    // the main button moves the view; while this is on, it turns the view (D127)
    const [dragRotate, setDragRotate] = useState(() => store.get<boolean>(DRAG_KEY, false));
    const [soundOn, setSoundOn] = useState(() => store.get<boolean>(SOUND_KEY, true));
    const soundRef = useRef(soundOn);
    const toggleSound = () => {
        const enabled = !soundRef.current;
        soundRef.current = enabled;
        setSoundOn(enabled);
        store.set(SOUND_KEY, enabled);
    };
    // D145: shadows and relief by default on every device; one that really cannot keep up falls back to the plain look by itself
    const [quality, setQualityState] = useState<'beautiful' | 'simple'>(() => store.get<'beautiful' | 'simple'>(QUALITY_KEY, 'beautiful'));
    const softwareChecked = useRef(false);
    const setQuality = useCallback((q: 'beautiful' | 'simple') => {
        store.set(QUALITY_KEY, q);
        setQualityState(q);
    }, []);
    // D152: changes go to the server one after another (a block on a block just placed needs that one stored first); the page shows them at
    // once. `owed`: the prices of builds shown but not yet answered, kept off every wallet the server sends meanwhile
    const owed = useRef(0);
    /** the newest wallet the server sent; the balance shown is it minus `owed` */
    const serverWallet = useRef<WorldWallet | null>(null);
    const showBalance = () => {
        const w = serverWallet.current;
        if (w) setState((s) => (s ? { ...s, wallet: { ...w, balance: Math.max(0, w.balance - owed.current) } } : s));
    };
    // D151: admin mode (administrators only): no points, land anywhere, blocks signed "admin"
    const [adminMode, setAdminModeState] = useState(() => store.get<boolean>(ADMIN_KEY, true));
    const setAdminMode = (on: boolean) => {
        store.set(ADMIN_KEY, on);
        setAdminModeState(on);
    };
    const adminOn = Boolean(state?.admin && adminMode);
    const [taskGroup, setTaskGroup] = useState<BlockGroup | null>(null);
    const viewer = useWorldViewer(state?.signedIn);
    const projectGoal = useProjectGoal(viewer);
    const [requestedGoal] = useState(() => new URLSearchParams(location.search).get('goal') === '1');
    const openGoal = useRef(requestedGoal);
    const [sharedBuild, setSharedBuild] = useState<boolean>();
    const daily = useDailyTask(state, viewer, adminOn, (block) => {
        engineRef.current?.playDailyCelebration(block);
        if (soundRef.current) playDailyApplause();
    }, sharedBuild);
    const [yardGroup, setYardGroup] = useState<Suggestion | null>(null);
    const group = yardGroup ?? (!daily.task?.done && daily.task?.rule.group === taskGroup ? taskGroup : null);
    const [adminOpen, setAdminOpen] = useState(false);
    // D226: with the admin window open and no block chosen, a click on the map asks who removed blocks there
    const [adminPlace, setAdminPlace] = useState<{ x: number; z: number } | null>(null);
    const adminAsks = useRef(false);
    adminAsks.current = adminOpen;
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
    // TG_013 stage 2: the design in the My Home tab, kept across closing the panel and reloads
    const [draft, setDraftState] = useState<HomeRecipe>(() => {
        if (offer) return defaultRecipe(OFFER_HOME);
        const saved = store.get<HomeRecipe | null>(DRAFT_KEY, null);
        try {
            if (saved && recipeProblem(saved) === null) return upgradeRecipe(saved);
        } catch {
            /* a stale or damaged draft: start again */
        }
        return randomRecipe('cottage', seededRandom(seedOf()));
    });
    const setDraft = (r: HomeRecipe) => {
        store.set(DRAFT_KEY, r);
        setDraftState(r);
    };
    // TG_013 stage 3: a design tried on the map: local only, never a write
    const [tryTarget, setTryTarget] = useState<TryTarget | null>(null);
    const [tryRot, setTryRot] = useState(0);
    const [tryAnchor, setTryAnchor] = useState<PlanAnchor | null>(null);
    const [tryReport, setTryReport] = useState<FitReport | null>(null);
    const [pinned, setPinned] = useState(false);
    const tryingRef = useRef(false);
    tryingRef.current = tryTarget !== null;
    const tryPlan = useMemo<TryPlan | null>(() => {
        if (!tryTarget) return null;
        if (tryTarget.kind === 'home') return homeTry(draft);
        const idea = IDEAS.find((i) => i.id === tryTarget.id);
        return idea ? ideaTry(idea, tryRot) : null;
    }, [tryTarget, draft, tryRot]);
    const startTry = (target: TryTarget, at?: PlanAnchor, rot?: number) => {
        const engine = engineRef.current;
        setPending(null);
        engine?.setGhost(null);
        setPriceTag(null);
        setHoverLine(null);
        if (rot !== undefined) setTryRot(rot);
        setTryAnchor(at ?? (engine ? { x: Math.round(engine.view.x), z: Math.round(engine.view.z) } : { x: 0, z: 0 }));
        setPinned(false);
        setTryTarget(target);
        setIdeasOpen(false);
    };
    const cancelTry = () => {
        setTryTarget(null);
        setTryReport(null);
        engineRef.current?.setPlanGhost(null);
        onHover.current(lastHover.current);
    };
    const returnToIdeas = () => {
        if (starting) return;
        setIdeasTab(tryTarget?.kind === 'idea' ? IDEAS.find(i => i.id === tryTarget.id)?.effort ?? 'simple' : 'home');
        cancelTry();
        setIdeasOpen(true);
    };
    const rotateTry = () => {
        if (starting) return;
        if (tryTarget?.kind === 'home') setDraft({ ...draft, rot: ((draft.rot + 1) & 3) as HomeRecipe['rot'] });
        else setTryRot((v) => (v + 1) & 3);
    };
    const nudgeTry = (dx: number, dz: number) => {
        if (starting) return;
        if (!tryAnchor) return;
        const next = { ...tryAnchor, x: tryAnchor.x + dx, z: tryAnchor.z + dz };
        setPinned(fitAt(next)?.tone === 'ok');
        setTryAnchor(next);
    };
    // an ordinary plan becomes a guide where it was tried: it claims nothing and costs nothing
    const guideFromTry = () => {
        if (!state?.signedIn || tryTarget?.kind !== 'idea' || !tryAnchor || !pinned || fitAt(tryAnchor)?.tone !== 'ok') return;
        if (full) return;
        const project: GuideProject = { id: tryTarget.id, rot: tryRot, anchor: tryAnchor, palette: {}, mode: 'missing', layer: null, collapsed: false };
        saveProjects({ items: [...projects.items, project], active: projects.items.length });
        setHomeGuide({ ...homeGuide, hidden: true });
        cancelTry();
    };
    const anchorOf = (h: Hover): { x: number; z: number } | null => (h?.kind === 'block' ? { x: h.block.x, z: h.block.z } : h?.kind === 'water' ? { x: h.x, z: h.z } : null);
    // an idea tried on the map stands on the surface under the pointer: the ground, or a raised platform somebody built (a home stays on the ground)
    const tryAnchorOf = (h: Hover): PlanAnchor | null => {
        const a = anchorOf(h);
        const engine = engineRef.current;
        if (!a || h?.kind !== 'block' || h.block.y < 1 || !engine || !tryPlan || tryPlan.kind !== 'idea') return a;
        const y = standLevel((level) => engine.blockAt(a.x, level, a.z)?.type, h.block.y, tryPlan.size.height);
        return y > 0 ? { ...a, y } : a;
    };
    // TG_013 stage 4: the account's own home (from the server) and the protected plots in view
    const [home, setHome] = useState<WorldHomeState | null>(null);
    // TG_013 stage 5: the guide. An ordinary one is kept here (never a protection); the home's is rebuilt from the server recipe
    type Projects = { items: GuideProject[]; active: number | null };
    const [accountProjects, setAccountProjects] = useState<Projects>(() => {
        const old = store.get<(GuideProject & { ctx: string }) | null>(GUIDE_KEY, null);
        const items = old?.ctx === 'acct' ? [old] : [];
        const saved = store.get<Projects>(GUIDE_KEY + '_acct', { items, active: items.length ? 0 : null });
        return { ...saved, items: saved.items.filter(g => IDEAS.some(i => i.id === g.id)) };
    });
    const projects = state?.signedIn ? accountProjects : { items: [], active: null };
    const projectsNow = useRef(projects);
    projectsNow.current = projects;
    const saveProjects = (next: Projects) => {
        if (!state?.signedIn) return;
        projectsNow.current = next;
        store.set(GUIDE_KEY + '_acct', next);
        setAccountProjects(next);
    };
    const unfinishedHome = !!home && !home.expired && (home.status === 'pending' || home.status === 'building');
    const full = projects.items.length + Number(unfinishedHome) >= 2;
    const setGuide = (g: GuideProject) => {
        saveProjects({ ...projects, items: projects.items.map((item, i) => i === projects.active ? g : item) });
    };
    const removeProject = (index: number) => {
        const active = projects.active;
        saveProjects({
            items: projects.items.filter((_, i) => i !== index),
            active: active === null || active === index ? null : active > index ? active - 1 : active,
        });
    };
    const [homeGuide, setHomeGuideState] = useState(() => store.get<{ mode: GuideMode; layer: number | null; collapsed: boolean; hidden: boolean }>(GUIDE_HOME_KEY, { mode: 'missing', layer: null, collapsed: false, hidden: false }));
    const setHomeGuide = (g: typeof homeGuide) => {
        store.set(GUIDE_HOME_KEY, g);
        setHomeGuideState(g);
    };
    const projectBuild = useRef<{ project: GuideProject; id: number } | null>(null);
    const completedProjects = useRef(new Map<number, { project: GuideProject; expires: number }>());
    const restoreProject = useRef<(id: number) => void>(() => {});
    const [guideSeen, setGuideSeen] = useState<GuideView | null>(null);
    const guideChoice = useNextChoice(guideSeen?.choices ?? []);
    const [milestone, setMilestone] = useState(false);
    const ordinaryGuide = projects.active === null ? null : projects.items[projects.active] ?? null;
    const guidedHome = home && (home.status === 'pending' || home.status === 'building') && home.recipe && !home.expired && !ordinaryGuide && !homeGuide.hidden ? home : null;
    // the plan as the idea draws it (no palette): the materials panel lists its materials, so a swapped one can be swapped again or back
    const guideBasePlan = useMemo<TryPlan | null>(() => {
        const idea = ordinaryGuide ? IDEAS.find((i) => i.id === ordinaryGuide.id) : undefined;
        return idea ? ideaTry(idea, ordinaryGuide!.rot) : null;
    }, [ordinaryGuide?.id, ordinaryGuide?.rot]);
    const guidePlan = useMemo<TryPlan | null>(() => {
        if (ordinaryGuide) {
            const idea = IDEAS.find((i) => i.id === ordinaryGuide.id);
            return idea ? applyPalette(ideaTry(idea, ordinaryGuide.rot), ordinaryGuide.palette) : null;
        }
        if (guidedHome?.recipe) {
            try {
                return homeTry(guidedHome.recipe as HomeRecipe);
            } catch {
                return null; // a recipe of a retired version: the plot still stands, no guide
            }
        }
        return null;
    }, [ordinaryGuide, guidedHome?.recipe]);
    const guideAnchor = useMemo<PlanAnchor | null>(() => {
        if (ordinaryGuide) return ordinaryGuide.anchor;
        if (!guidedHome?.recipe || !guidePlan || !guidedHome.core) return null;
        // the plan's origin is where its core starts: the server keeps the core, the recipe gives the offset
        const core0 = plotOf(planHome(guidedHome.recipe as HomeRecipe), 0, 0).core;
        const [cx, cz] = centreOf(guidePlan);
        return { x: guidedHome.core[0] - core0[0] + cx, z: guidedHome.core[1] - core0[1] + cz };
    }, [ordinaryGuide, guidedHome, guidePlan]);
    const guideSettings = ordinaryGuide ?? homeGuide;
    const setGuideSettings = (patch: Partial<{ mode: GuideMode; layer: number | null; collapsed: boolean }>) => {
        if (ordinaryGuide) setGuide({ ...ordinaryGuide, ...patch });
        else setHomeGuide({ ...homeGuide, ...patch });
    };
    useEffect(() => {
        if (!openGoal.current || loading || !projectGoal.ready) return;
        openGoal.current = false;
        const project = projectGoal.goal?.project;
        if (!project) return;
        if (project.kind === 'home') {
            setDraftState(upgradeRecipe(project.recipe));
            setIdeasTab('home');
        } else setIdeasTab(IDEAS.find(i => i.id === project.id)?.effort ?? 'simple');
        setIdeasOpen(true);
    }, [loading, projectGoal.ready, projectGoal.goal]);
    const savedProject = projectGoal.goal?.project;
    useEffect(() => {
        if (home?.status !== 'completed' || savedProject?.kind !== 'home' || !home.recipe) return;
        const recipe = home.recipe;
        // a goal saved before recipe v3 matches the completed home on every field but the version and the floor
        const stale = savedProject.recipe.v < 3;
        if (Object.entries(savedProject.recipe).every(([k,v]) => (stale && (k === 'v' || k === 'floor')) || sameValue(v, recipe[k as keyof typeof recipe]))) projectGoal.set(null);
    }, [home, savedProject]);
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
    const cancelButton = home?.status === 'pending' && !home.expired ? (
                            <button className="btn" type="button" disabled={cancelling} onClick={() => void cancelChoice()}>
                                <i className="pi pi-times" aria-hidden="true" /> {t('world.home.cancelChoice')}
                            </button>
                        ) : undefined;
    const protectedPlots = useRef<Array<[number, number, number, number]>>([]);
    // TG_014: the letters around the homes in view (from the plots read) and the viewer's own (their album read): own ones are clickable
    const plotLetters = useRef<DropHome[]>([]);
    const [ownLetters, setOwnLetters] = useState<WorldLetters['waiting']>([]);
    const pushDrops = useRef<() => void>(() => {});
    pushDrops.current = () => {
        const engine = engineRef.current;
        if (!engine) return;
        const own = home?.status === 'completed' && home.key && home.plot ? home : null;
        const homes: DropHome[] = plotLetters.current.filter((h) => h.key !== own?.key);
        if (own && ownLetters.length) homes.push({ key: own.key!, plot: own.plot!, tree: own.tree, letters: ownLetters });
        engine.setLetterDrops(homes, new Set(ownLetters.map((l) => l[0])));
    };
    useEffect(() => pushDrops.current(), [ownLetters, home]);
    // D191: the letters in the viewer's album ("lang:letter" -> count): rare pieces are paid with them
    const [albumHave, setAlbumHave] = useState<Record<string, number>>({});
    const albumHaveRef = useRef(albumHave);
    albumHaveRef.current = albumHave;
    const refreshOwnLetters = useRef<() => void>(() => {});
    // only the newest album read is applied (an older answer arriving last would undo a newer deduction)
    const lettersSeq = useRef(0);
    refreshOwnLetters.current = () => {
        if (!state?.signedIn) return;
        const seqNow = ++lettersSeq.current;
        fetchWorldLetters()
            .then((a) => {
                if (seqNow !== lettersSeq.current) return;
                if (home?.status === 'completed') setOwnLetters((prev) => (sameValue(prev, a.waiting) ? prev : a.waiting));
                const have: Record<string, number> = {};
                for (const p of a.pages) for (const [letter, count] of Object.entries(p.letters)) if (count > 0) have[`${p.lang}:${letter}`] = count;
                setAlbumHave((prev) => (sameValue(prev, have) ? prev : have));
            })
            .catch(() => {});
    };
    useEffect(() => {
        refreshOwnLetters.current();
        // new letters come every five minutes at most (the server's fold); without a finished home none come
        if (home?.status !== 'completed') return;
        const timer = window.setInterval(() => refreshOwnLetters.current(), 150_000);
        return () => window.clearInterval(timer);
    }, [state?.signedIn, home?.status]);
    const refreshPlots = useRef<(force?: boolean) => void>(() => {});
    const plotRequest = useRef<{ engine: WorldEngine; area: string } | null>(null);
    refreshPlots.current = (force = true) => {
        const engine = engineRef.current;
        if (!engine || !state) return;
        const keys = engine.visibleChunks().slice(0, 64);
        if (!keys.length) return;
        const area = keys.map(([cx, cz]) => `${cx}:${cz}`).sort().join(',');
        if (!force && plotRequest.current?.engine === engine && plotRequest.current.area === area) return;
        const request = { engine, area };
        plotRequest.current = request;
        fetchWorldHomes(keys)
            .then((r) => {
                if (plotRequest.current !== request || engineRef.current !== engine) return;
                const homeKey = homeKeyRef.current;
                protectedPlots.current = r.plots.filter(p => p.key !== homeKey).map(p => p.plot);
                engine.setPlotOutlines(r.plots
                    .filter((p) => p.status === 'building' && (p.key === homeKey || !p.hideOutline))
                    .map((p) => ({ x0: p.plot[0], z0: p.plot[1], x1: p.plot[2], z1: p.plot[3], own: p.key === homeKey })));
                const trees = r.plots.flatMap((p) => (p.tree ? [p.tree] : []));
                setPlotTrees((prev) => (sameValue(prev, trees) ? prev : trees));
                const plaques = r.plots.flatMap((p) => (p.plaque ? [{ key: p.key, ...p.plaque }] : []));
                plotLetters.current = r.plots.filter((p) => p.letters?.length).map((p) => ({ key: p.key, plot: p.plot, tree: p.tree, letters: p.letters! }));
                pushDrops.current();
                engine.setHomeLife(r.plots.map((p) => ({ key: p.key, plot: p.plot, status: p.status, residents: p.residents, practisedAgo: p.practisedAgo, plaque: p.plaque, mailbox: p.mailbox })));
                setPlotPlaques((prev) => (sameValue(prev, plaques) ? prev : plaques));
            })
            .catch(() => {
                if (plotRequest.current === request) plotRequest.current = null;
            });
    };
    // TG_013 stage 7: the home panel, the plaque being read, the plaques in view and the entry preference
    const [homePanel, setHomePanel] = useState(false);
    const yard = useHomeProgress(home, viewer, loading ? null : engineRef.current, syncRef.current);
    const [plaqueKey, setPlaqueKey] = useState<string | null>(null);
    // D196: the name board whose text panel is open, and the texts of the boards in view
    const [signId, setSignId] = useState<number | null>(null);
    const signLoader = useRef<SignTextLoader | null>(null);
    // TG_014: the letter album (a modal book); the map rests under it
    const [albumOpen, setAlbumOpen] = useState(false);
    const [albumHintActive, setAlbumHintActive] = useState(false);
    const albumSeen = useRef(false);
    // the explorer's notebook (local statistics of what was seen, explorer.ts), a modal like the album
    const [explorerOpen, setExplorerOpen] = useState(false);
    useEffect(() => {
        engineRef.current?.setCovered(albumOpen || explorerOpen);
    }, [albumOpen, explorerOpen]);
    // the sounds of places near the middle of the view (a fountain, the monument's building site), and the time spent looking around
    useEffect(() => {
        const ambience = new WorldAmbience();
        let lastInput = performance.now();
        const input = () => (lastInput = performance.now());
        for (const kind of ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const) window.addEventListener(kind, input, { passive: true });
        const sound = setInterval(() => {
            const engine = engineRef.current;
            const seen = document.visibilityState === 'visible';
            ambience.set(engine ? engine.soundLevels() : { fountain: 0, construction: 0, traffic: 0 }, soundRef.current && seen);
        }, 500);
        // the birds, the cat, the sea and the fireworks are heard when they happen near the middle of the view
        setWorldSoundSink((kind, x, z) => {
            const engine = engineRef.current;
            if (engine && soundRef.current && document.visibilityState === 'visible') playLifeSound(kind, engine.soundLevelAt(x, z));
        });
        const clock = setInterval(() => {
            if (document.visibilityState === 'visible' && performance.now() - lastInput < 120_000) explorer.time(5);
        }, 5000);
        return () => {
            clearInterval(sound);
            clearInterval(clock);
            for (const kind of ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const) window.removeEventListener(kind, input);
            ambience.dispose();
            setWorldSoundSink(null);
        };
    }, []);
    const [plotPlaques, setPlotPlaques] = useState<Array<{ key: string; x: number; y: number; z: number; rot: number; style: 'starter' | 'keyboard' | 'speed' | 'accuracy' }>>([]);
    const plotPlaquesRef = useRef(plotPlaques);
    plotPlaquesRef.current = plotPlaques;
    const [entryHome, setEntryHomeState] = useState(() => store.get<boolean>(ENTRY_KEY, false));
    const setEntryHome = (on: boolean) => {
        store.set(ENTRY_KEY, on);
        setEntryHomeState(on);
    };
    // TG_013 stage 6: planted trees in view, and the planting step (species, cell, preview size)
    const [plotTrees, setPlotTrees] = useState<Array<{ species: TreeSpecies; stage: number; x: number; z: number }>>([]);
    const [plantSpecies, setPlantSpecies] = useState<TreeSpecies | null>(null);
    const [plantCell, setPlantCell] = useState<PlantSpot | null>(null);
    const plantStage = treeStage(state?.progress.chars ?? 0);
    const [plantSpots, setPlantSpots] = useState<PlantSpot[]>([]);
    const [planting, setPlanting] = useState(false);
    const plantSpotsRef = useRef<PlantSpot[]>([]);
    plantSpotsRef.current = plantSpots;
    useEffect(() => {
        setPlantCell(null);
        setPlantSpecies(null);
    }, [homeKey]);
    const plantReq = useRef<{ sig: string; id: string } | null>(null);
    const [starting, setStarting] = useState(false);
    const startHere = async () => {
        if (projects.items.length >= 2 || !tryPlan || tryTarget?.kind !== 'home' || !tryAnchor || starting || !pinned || fitAt(tryAnchor)?.tone !== 'ok') return;
        const [cx, cz] = centreOf(tryPlan);
        setStarting(true);
        try {
            const h = await startWorldHome({ requestId: requestId(), recipe: draft, x: tryAnchor.x - cx, z: tryAnchor.z - cz });
            setHome(h);
            saveProjects({ ...projects, active: null });
            setHomeGuide({ mode: 'missing', hidden: false, collapsed: false, layer: null });
            cancelTry();
            show({ key: 'world.home.started', tone: 'info' });
            refreshPlots.current();
        } catch (e) {
            const d = e instanceof ApiRequestError ? (e.details as { kind?: string } | undefined) : undefined;
            const code = e instanceof ApiRequestError ? e.code : 'NETWORK';
            const key = code === 'PLOT_CONFLICT' ? `world.home.errors.${d?.kind ?? 'plot'}` : `world.home.errors.${code}`;
            show({ key: t(key, { defaultValue: '' }) ? key : 'world.errors.generic', tone: 'bad' });
        } finally {
            setStarting(false);
        }
    };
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
    const plotCentre = (p: [number, number, number, number]): [number, number] => [Math.round((p[0] + p[2]) / 2), Math.round((p[1] + p[3]) / 2)];
    const goToPlot = (p: [number, number, number, number]) => {
        const engine = engineRef.current;
        const sync = syncRef.current;
        if (engine && sync) void goHome(engine, sync, plotCentre(p));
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
    const signInFromTry = () => {
        if (tryTarget) store.set(TRY_KEY, { target: tryTarget, at: tryAnchor, rot: tryRot, when: Date.now() });
        onNavigate('/login');
    };
    const dismissInvite = () => {
        if (!previewWelcome) store.set(INVITE_KEY, true);
        setInviteDismissed(true);
    };
    const [reportOpen, setReportOpen] = useState(false);
    // D153: the small map of the world; it redraws its frame when the view moves
    const [mapOpen, setMapOpenState] = useState(() => store.get<boolean>(MAP_KEY, false));
    // a cutaway by layers (only this page's view): the highest layer shown and the top of the slider
    const [cut, setCutState] = useState<{ y: number; max: number } | null>(null);
    const setCut = (next: { y: number; max: number } | null) => {
        setCutState(next);
        engineRef.current?.setCut(next ? next.y : null);
    };
    // the mouse wheel over the slider moves it a layer a notch (a native listener: React's wheel listeners cannot stop the page scrolling)
    const cutPanel = useRef<HTMLDivElement | null>(null);
    const cutRef = useRef(cut);
    cutRef.current = cut;
    const cutOn = cut !== null;
    useEffect(() => {
        const panel = cutPanel.current;
        if (!cutOn || !panel) return;
        const onWheel = (e: WheelEvent) => {
            const now = cutRef.current;
            if (!now || e.deltaY === 0) return;
            e.preventDefault();
            const y = Math.max(0, Math.min(now.max, now.y + (e.deltaY < 0 ? 1 : -1)));
            if (y !== now.y) setCut({ y, max: now.max });
        };
        panel.addEventListener('wheel', onWheel, { passive: false });
        return () => panel.removeEventListener('wheel', onWheel);
    }, [cutOn]);
    const toggleCut = () => {
        const engine = engineRef.current;
        if (cut || !engine) return setCut(null);
        const max = Math.max(1, Math.min(WORLD.maxY, engine.topLayer()));
        setCut({ y: max, max });
    };
    const setMapOpen = (on: boolean) => {
        store.set(MAP_KEY, on);
        setMapOpenState(on);
    };
    const mapDraw = useRef<(() => void) | null>(null);
    const subscribeMap = useCallback((draw: (() => void) | null) => {
        mapDraw.current = draw;
    }, []);
    const [firstBlock, setFirstBlock] = useState(false);
    // D151: the price next to the pointer (with its multiplier)
    const debugEl = useRef<HTMLPreElement | null>(null);
    const [priceTag, setPriceTagState] = useState<{ text: string; bad: boolean } | null>(null);
    const setPriceTag = useCallback((v: typeof priceTag) => setPriceTagState((p) => (sameValue(p, v) ? p : v)), []);
    const tagEl = useRef<HTMLDivElement | null>(null);
    const cursor = useRef<{ x: number; y: number } | null>(null);
    // D151: the blocks this person built (from the chunks and their own builds): prices depend on whose blocks are around
    const mine = useRef(new Set<number>());
    // the newest answer wins: wallet and figures from an older request never replace newer ones
    const seq = useRef({ sent: 0, applied: 0 });
    const live = useRef<LiveView>({ mode, typeId, rot, state, adminOn, ideasOpen });
    live.current = { mode, typeId, rot, state, adminOn, ideasOpen };
    /** D167/D172: the notice for a special piece this person has not opened yet, or null (open, not special, or admin mode) */
    const lockOf = (id: string | null | undefined, s: { progress?: UnlockProgress } | null = live.current.state): Notice | null => {
        const b = id ? blockType(id) : undefined;
        const have = s?.progress ?? NO_PROGRESS;
        if (!b || !isSpecial(b) || live.current.adminOn || isUnlocked(b, have)) return null;
        return {
            ...lockText(b, have, t(`worldBlocks.${b.id}`), (v) => v.toLocaleString(currentLocale()), (key, values) => t(key, values)),
            tone: 'info',
            practice: true,
        };
    };
    /** D191: the notice when the album cannot pay for a rare piece */
    const rareShort = (p: LetterPrice): Notice => {
        const have = Object.values(albumHaveRef.current).filter((v) => v > 0);
        return {
            key: 'world.rare.notEnough',
            values: { total: fmt(p.total), kinds: fmt(p.kinds), have: fmt(have.reduce((a, b) => a + b, 0)), haveKinds: fmt(have.length) },
            tone: 'bad',
            practice: true,
        };
    };
    const inFlight = useRef(new Set<string>());
    const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const lastNotice = useRef({ text: '', at: 0 });
    const fmt = useCallback((n: number) => n.toLocaleString(currentLocale()), []);

    const show = useCallback((n: Notice | null) => {
        if (!n) {
            if (noticeTimer.current) clearTimeout(noticeTimer.current);
            setNotice(null);
            return;
        }
        // the same message again within two seconds is not shown twice
        const text = `${n.key}|${JSON.stringify(n.values ?? {})}`;
        const now = Date.now();
        if (lastNotice.current.text === text && now - lastNotice.current.at < 2000) return;
        if (noticeTimer.current) clearTimeout(noticeTimer.current);
        lastNotice.current = { text, at: now };
        setNotice(n);
        noticeTimer.current = setTimeout(() => setNotice(null), n.idea ? 12000 : n.practice || n.login ? 9000 : 4500);
    }, []);
    const noticeRef = useRef<(n: Notice | null) => void>(() => {});
    noticeRef.current = show;

    const applyServer = useCallback((stamp: number, wallet: WorldWallet, figures: WorldFigures) => {
        if (stamp < seq.current.applied) return;
        seq.current.applied = stamp;
        serverWallet.current = wallet;
        const balance = Math.max(0, wallet.balance - owed.current);
        setState((s) => (s ? { ...s, wallet: { ...wallet, balance }, figures } : s));
    }, []);

    // ---------- the view, the map and the timer ----------

    const refreshChunks = useRef<() => void>(() => {});
    useEffect(() => {
        if (!host.current) return;
        let engine: WorldEngine;
        try {
            let soundEnabled: Promise<boolean> | undefined;
            engine = new WorldEngine(host.current, {
                onGreet: (voice) => {
                    explorer.click('greet');
                    if (!soundRef.current) return;
                    soundEnabled ??= fetchSettings().then(s => s.values.typingSoundsEnabled ?? true).catch(() => false);
                    playGreeting(voice, soundEnabled);
                },
                onHover: (h, at, tree) => onHover.current(h, at, tree),
                onClick: (h, touch, tree) => onClick.current(h, touch, tree),
                onLetter: (id) => onLetter.current(id),
                onHonk: () => {
                    explorer.click('horn');
                    if (soundRef.current) playClickSound('horn');
                },
                canGreet: () => live.current.mode === 'build' && !live.current.typeId,
                onView: () => onView.current(),
            });
        } catch {
            setFailed('webgl');
            return;
        }
        engineRef.current = engine;
        engine.setOnline(onlineRef.current);
        engine.setOwnHome(homeKeyRef.current);
        // guests: this page's own walker went into a finished home it passed; the server counts one per visitor, home and day
        engine.onHomeVisit = (key) => recordHomeVisit.current(key);
        const signs = new SignTextLoader(engine, fetchWorldSignTexts);
        signs.start();
        signLoader.current = signs;
        engine.onBoardsChange = () => signs.boardsChanged();
        if (reservedRuns.current) engine.setReserved(reservedRuns.current);
        engine.setMachineZone(activeZone.current);
        const log = new RequestLog();
        log.start();
        requestLog.current = log;
        openedAt.current = performance.now();
        // development, or ?worldDebug on any build: the measurements (docs/internal/typeworld-plan.md) read the renderer and the sync from here
        const debug = import.meta.env.DEV || new URLSearchParams(window.location.search).has('worldDebug');
        if (debug) (window as unknown as { __world?: WorldEngine }).__world = engine;
        const sync = new WorldSync(
            engine,
            {
                chunks: (keys) =>
                    fetchWorldChunks(keys).then((r) => {
                        for (const id of r.mine ?? []) mine.current.add(id);
                        return r;
                    }),
                // the cacheable map: tiles kept by the browser and the edge; the keys tell which are current
                tileIndex: (tiles) =>
                    fetchWorldTileIndex(tiles).then((r) => {
                        for (const id of r.mine ?? []) mine.current.add(id);
                        return r;
                    }),
                tile: fetchWorldTile,
                keptTile: keptWorldTile,
                changes: (since) => {
                    const stamp = ++seq.current.sent;
                    return fetchWorldChanges(since).then((c) => (((c as WorldChanges & { stamp?: number }).stamp = stamp), c));
                },
            },
            (c) => {
                applyServer((c as WorldChanges & { stamp?: number }).stamp ?? 0, c.wallet, c.figures);
                showActivity.current(c);
                for (const ch of c.changes) if (ch[1] === 'destroy') {
                    restoreProject.current(ch[7]);
                    daily.removed(ch[7]);
                }
                // the machines go to the monument's new blocks (engine: only those on its land)
                engine.construction(c.changes.filter((ch) => ch[1] === 'build').map((ch) => ({ x: ch[2], y: ch[3], z: ch[4] })));
            },
        );
        syncRef.current = sync;
        if (debug) (window as unknown as { __worldSync?: WorldSync }).__worldSync = sync;
        let closed = false;
        // the loading line: 'connect' until the state, 'map' until the chunks in view are known (after the first view is placed),
        // 'draw' until their meshes are built; given up after OPENING_MS whatever happens (a failed chunk waits for its retry)
        let phase: 'connect' | 'map' | 'draw' = 'connect';
        let placed = false;
        let mostLeft = 0;
        const openedAtMs = performance.now();
        const show = (step: 'connect' | 'map' | 'draw', share: number) =>
            setLoading((prev) => (prev && prev.step === step && Math.abs(prev.share - share) < 0.02 ? prev : { step, share }));
        const openingTimer = setInterval(() => {
            if (closed) return;
            const late = performance.now() - openedAtMs > OPENING_MS;
            if (phase === 'connect') return show('connect', 0.08);
            if (phase === 'map') {
                if (!placed && !late) return show('map', 0.15);
                const keys = engine.visibleChunks();
                const known = keys.filter(([cx, cz]) => sync.isLoaded(cx, cz)).length;
                if (known < keys.length && !late) return show('map', 0.15 + (0.55 * known) / keys.length);
                phase = 'draw';
            }
            const left = engine.pendingRebuild;
            mostLeft = Math.max(mostLeft, left);
            if (!engine.rebuilding || late) {
                clearInterval(openingTimer);
                setLoading(null);
                engine.constructionFromNewest();
                keepTiles(atHome ? HOME_TILES_KEY : TILES_KEY);
                return;
            }
            show('draw', 0.7 + 0.3 * (mostLeft ? 1 - left / mostLeft : 1));
        }, 120);
        let saveTimer: ReturnType<typeof setTimeout> | null = null;
        // somebody who saves data, a slow connection or a small device loads only what is on the screen
        const device = navigator as { deviceMemory?: number; connection?: { saveData?: boolean; effectiveType?: string } };
        const readsAhead = !device.connection?.saveData && (device.connection?.effectiveType ?? '4g') === '4g' && (device.deviceMemory ?? 8) > 4;
        const loader = new ViewLoader({
            view: () => engine.wantedChunks(),
            // nearest first; what was read before stays known, so only new ground is asked for
            load: (chunks) => sync.ensure(chunks),
            ahead: () => (readsAhead && sync.roomy && document.visibilityState === 'visible' ? engine.chunksAhead() : null),
            still: () => refreshPlots.current(false),
            loaded: () => engine.constructionFromNewest(),
        });
        const load = () => loader.moved();
        refreshChunks.current = load;
        let walked: { x: number; z: number } | null = null;
        onView.current = () => {
            // the way the view travelled; a jump (the map, a link, a search) is no walk
            const v = engine.view;
            if (walked) {
                const d = Math.hypot(v.x - walked.x, v.z - walked.z);
                if (d < 40) explorer.move(d);
            }
            walked = { x: v.x, z: v.z };
            load();
            placeMonument.current();
            placeActivity.current();
            mapDraw.current?.();
            if (saveTimer) clearTimeout(saveTimer);
            // only a view somebody has seen is remembered, never the engine's own before the first one is placed
            saveTimer = setTimeout(() => {
                if (!placed) return;
                store.set(CAMERA_KEY, engine.view);
                keepTiles();
            }, 800);
        };
        // the tiles of the view on the screen, for a quick start of the next visit (their keys are known once they are loaded)
        const keepTiles = (key = TILES_KEY) => {
            const tiles = sync.keysOf(engine.visibleChunks());
            if (tiles.length) store.set(key, tiles.slice(0, 64));
        };
        const saved = store.get<CameraView | null>(CAMERA_KEY, null);
        const hasSaved = !!saved && Number.isFinite(saved.x);
        const homeWanted = store.get<boolean>(ENTRY_KEY, false);
        // A reload: the remembered place at once, from the tiles this browser keeps, while the server is still being asked. A link to a
        // place, or a home whose place is not known yet, waits for the server as before.
        let atHome = false;
        const homeAt = homeWanted ? store.get<[number, number] | null>(HOME_AT_KEY, null) : null;
        const opening = earlyOpening({ search: window.location.search, offer: !!offer, homeWanted, homeAt, saved, height: host.current.clientHeight });
        const early = opening?.at ?? null;
        if (opening) {
            engine.setView(opening.view);
            void sync.warm(store.get<TileKey[]>(early === 'home' ? HOME_TILES_KEY : TILES_KEY, []));
        }
        void (async () => {
            try {
                const s = await fetchWorldState(!saved);
                if (closed) return;
                sync.begin(s.revision);
                serverWallet.current = s.wallet;
                setState(s);
                phase = 'map';
                // D168: "Look" on the practice page opens the world at a shared monument (?x=..&z=..)
                const asked = new URLSearchParams(window.location.search);
                const ax = Number(asked.get('x'));
                const az = Number(asked.get('z'));
                const ay = Number(asked.get('y'));
                const inWorld = (v: number) => Number.isSafeInteger(v) && Math.abs(v) <= WORLD.maxXZ;
                // the place is used once: a reload opens the saved view again
                const linkKey = asked.get('home');
                directLink.current = offer || asked.has('goal') || asked.has('x') || asked.has('z') || linkKey !== null;
                if (offer) {
                    setIdeasTab('home');
                    setIdeasOpen(true);
                }
                if (directLink.current) window.history.replaceState(window.history.state, '', window.location.pathname);
                // TG_013 stage 7: a home link (its opaque key) or, with the preference on, the account's own home; a link that no longer leads anywhere says so
                let homeTarget: [number, number] | null = null;
                if (linkKey !== null && !(asked.has('x') && asked.has('z'))) {
                    if (/^[0-9a-f]{24}$/.test(linkKey)) homeTarget = await fetchHomePlaque(linkKey).then((p) => centreOfPlot(p.plot)).catch(() => null);
                    if (!homeTarget) noticeRef.current({ key: 'world.myHome.gone', tone: 'info' });
                } else if (!directLink.current && s.signedIn && homeWanted) {
                    const answer = homeAnswer(await fetchWorldHome().catch(() => null), early, homeAt);
                    homeTarget = answer.target;
                    if (answer.remember !== undefined) store.set(HOME_AT_KEY, answer.remember);
                    atHome = !!homeTarget;
                } else if (!s.signedIn) store.set(HOME_AT_KEY, null);
                if (closed) return;
                if (asked.has('x') && asked.has('z') && inWorld(ax) && inWorld(az)) {
                    await goHome(engine, sync, [ax, az]);
                    // the person's own block: framed in gold until the page closes
                    if (asked.has('y') && Number.isSafeInteger(ay) && ay >= 0 && ay <= WORLD.maxY) engine.mark({ x: ax, y: ay, z: az });
                }
                else if (homeTarget) {
                    // there already, and the person may have moved on meanwhile
                    if (early !== 'home' || homeAt![0] !== homeTarget[0] || homeAt![1] !== homeTarget[1]) await goHome(engine, sync, homeTarget, savedTurn(saved));
                }
                else if (early === 'saved') { /* placed before the server answered */ }
                else if (hasSaved) engine.setView(openingView(saved!, host.current?.clientHeight ?? 0));
                // D151: a builder's first view opens at their newest block, wherever the world has grown since
                else if (s.home) await goHome(engine, sync, s.home);
                else await goCoast(engine, sync, s, seedOf());
                placed = true;
                sync.start();
            } catch {
                clearInterval(openingTimer);
                if (!closed) {
                    setLoading(null);
                    setFailed('load');
                }
            }
        })();
        // Render one picture per task to keep GPU readbacks from blocking a whole batch.
        let iconTimer: ReturnType<typeof setTimeout> | null = null;
        const remaining = new Set(BLOCK_TYPES.map((b) => b.id));
        let made: Record<string, string> = {};
        let madeCount = 0;
        const next = () => {
            iconTimer = null;
            if (closed) return;
            if (document.visibilityState === 'hidden') return;
            // the world first: while the loaded area is still being drawn (the first opening) the pictures wait, a readback each
            if (engine.rebuilding) {
                iconTimer = setTimeout(next, 120);
                return;
            }
            const wanted = () => nextIcon(iconWish.current, cardsInView.current, remaining);
            const id = wanted();
            if (!id) {
                if (madeCount) {
                    const batch = made;
                    made = {};
                    madeCount = 0;
                    setIcons((m) => ({ ...m, ...batch }));
                }
                return;
            }
            remaining.delete(id);
            made[id] = engine.icon(id);
            madeCount++;
            const more = wanted();
            // four at a time, and at once when the screen has all of its own
            if (madeCount === 4 || !more || (cardsInView.current.has(id) && !cardsInView.current.has(more))) {
                const batch = made;
                made = {};
                madeCount = 0;
                setIcons((m) => ({ ...m, ...batch }));
            }
            if (more) iconTimer = setTimeout(next, 0);
        };
        const wake = () => { if (!closed && !iconTimer) iconTimer = setTimeout(next, 0); };
        wakeIcons.current = wake;
        document.addEventListener('visibilitychange', wake);
        iconTimer = setTimeout(next, 50);
        // ?worldDebug: the measurements panel (docs/internal/typeworld-performance-plan.md, Phase 0), written straight into its element
        let debugTimer: ReturnType<typeof setInterval> | null = null;
        if (DEBUG_PANEL) {
            let frames = engine.frames;
            let at = performance.now();
            debugTimer = setInterval(() => {
                const el = debugEl.current;
                if (!el) return;
                const now = performance.now();
                const fps = ((engine.frames - frames) * 1000) / (now - at);
                frames = engine.frames;
                at = now;
                const info = engine.renderer.info;
                const calls = (path: string) => {
                    const list = performance.getEntriesByType('resource').filter((e) => e.name.includes(path)) as PerformanceResourceTiming[];
                    const e = list[list.length - 1];
                    if (!e) return '-';
                    const server = e.serverTiming?.map((s) => `${s.name} ${Math.round(s.duration)}${s.description ? ` (${s.description})` : ''}`).join(', ');
                    return `${Math.round(e.duration)} ms${server ? ` [${server}]` : ''} x${list.length}`;
                };
                el.textContent = [
                    `fps ${fps.toFixed(0)} (frames drawn only while something changes)`,
                    `draw calls ${info.render.calls}, triangles ${info.render.triangles}, meshes ${engine.meshCount}`,
                    `blocks ${engine.blockCount}, drawn ${engine.drawnCount}, last rebuild ${engine.lastRebuildMs.toFixed(1)} ms`,
                    `pixel ratio ${engine.renderer.getPixelRatio()}, shadows ${engine.renderer.shadowMap.enabled ? 'on' : 'off'}`,
                    `gpu ${engine.gpu || '?'}${engine.softwareRendering ? ' (SOFTWARE)' : ''}`,
                    `chunks ${sync.loadedChunks}, chunk requests ${sync.requests}`,
                    `last tile keys ${calls('/world/tiles')}`,
                    `last tile ${calls('/world/tile/')}`,
                    `last build ${calls('/world/build')}`,
                    `last poll ${calls('/world/changes')}`,
                ].join('\n');
            }, 500);
        }
        return () => {
            closed = true;
            clearInterval(openingTimer);
            wakeIcons.current = () => {};
            document.removeEventListener('visibilitychange', wake);
            sync.stop();
            signs.stop();
            signLoader.current = null;
            loader.stop();
            for (const timer of [saveTimer, iconTimer]) if (timer) clearTimeout(timer);
            if (debugTimer) clearInterval(debugTimer);
            log.stop();
            requestLog.current = null;
            if (placed) store.set(CAMERA_KEY, engine.view);
            engine.dispose();
            engineRef.current = null;
            syncRef.current = null;
        };
    }, [applyServer]);

    /** D157: the lag report of this moment (null while the world is not drawn) */
    const collectReport = useCallback(() => {
        const engine = engineRef.current;
        const sync = syncRef.current;
        if (!engine || !sync) return null;
        const now = performance.now();
        return buildReport({
            openedAt: openedAt.current,
            now,
            perf: engine.perf,
            lastRebuildMs: engine.lastRebuildMs,
            render: engine.renderer.info.render,
            meshes: engine.meshCount,
            blocks: engine.blockCount,
            drawn: engine.drawnCount,
            quality: engine.look,
            shadows: engine.renderer.shadowMap.enabled,
            pixelRatio: engine.renderer.getPixelRatio(),
            gpu: engine.gpu,
            software: engine.softwareRendering,
            chunks: sync.loadedChunks,
            chunkRequests: sync.requests,
            requests: requestLog.current?.requests(now) ?? [],
        });
    }, []);

    // ---------- hover, click and the paid change: useWorldChanges.ts ----------
    const lastHover = useRef<Hover>(null);
    const shiftRef = useRef(false);
    const onHover = useRef<(h: Hover, at?: { x: number; y: number }, tree?: {x: number; z: number}) => void>(() => {});
    const { act, isMine, placeTag, preview, takeBack, takeBackRef, targetOf, undo } = useWorldChanges({
        albumHaveRef, applyServer, cursor, daily, dismissInvite, engineRef, fmt, guidePlan, home, inFlight, infosRef, inviteDismissed, lastHover, live, lockOf, mine, onHover, ordinaryGuide, owed, plotTrees, projectBuild, rareShort, refreshOwnLetters, refreshPlots, restoreProject, seq, serverWallet, setAlbumHave, setEditedWorld, setFirstBlock, setHome, setHoverLine, setPriceTag, setRecent, setState, setWarnDestroy, shiftRef, show, showBalance, soundRef, syncRef, tryTarget,
    });

    const tryKeys = useRef({ rotate: () => {}, cancel: () => {}, nudge: (_dx: number, _dz: number) => {} });
    /** where the last press on the map was (a tap's details are shown there) */
    const tapAt = useRef({ x: 0, y: 0 });
    const keyActRef = useRef<(kind: 'build' | 'destroy') => void>(() => {});
    const releaseRef = useRef<() => void>(() => {});
    const [treeTip, setTreeTip] = useState<Notice | null>(null);
    const hoverTree = useRef<{x: number; z: number} | undefined>(undefined);
    const onClick = useRef<(h: Hover, touch: boolean, tree?: { x: number; z: number }) => void>(() => {});
    // TG_014: picking up one's own letter: it rises into the album; a letter already gone just disappears
    const onLetter = useRef<(id: number) => void>(() => {});
    onLetter.current = (id) => {
        engineRef.current?.collectLetter(id);
        setOwnLetters((prev) => prev.filter((l) => l[0] !== id));
        collectWorldLetter(id)
            .then((r) => {
                const picked = r.picked;
                if (!picked) return;
                setAlbumHave((prev) => ({ ...prev, [`${picked.lang}:${picked.letter}`]: picked.count }));
                show({ key: 'world.album.picked', values: { letter: picked.letter.toUpperCase(), n: fmt(r.total) }, tone: 'info' });
            })
            .catch(() => refreshOwnLetters.current());
    };
    const onView = useRef<() => void>(() => {});
    // D168: the shared monument being built, with its progress in a floating frame above it (refreshed every minute while open)
    const [monumentNow, setMonumentNow] = useState<CommunityStatus['active']>(null);
    /** the outline of the monuments' land, kept for an engine made later */
    const reservedRuns = useRef<CommunityLand['runs'] | null>(null);
    /** the zone of the monument being built now: the building machines stay there (they leave a finished one) */
    const activeZone = useRef<NonNullable<NonNullable<CommunityStatus['active']>['zone']> | null>(null);
    const monumentLabel = useRef<HTMLDivElement>(null);
    const placeMonument = useRef<() => void>(() => {});
    // other people building right now: their new blocks flash in the engine and their name floats over the newest one for a few seconds
    const activityLayer = useRef<HTMLDivElement>(null);
    const activity = useRef(new Map<string, { el: HTMLSpanElement; at: [number, number, number]; timer: ReturnType<typeof setTimeout> }>());
    const placeActivity = useRef<() => void>(() => {});
    placeActivity.current = () => {
        for (const a of activity.current.values()) {
            const p = engineRef.current?.screenOf(a.at[0], a.at[1] + 1.4, a.at[2]);
            a.el.style.display = p ? '' : 'none';
            if (p) a.el.style.transform = `translate(${Math.round(p.left)}px, ${Math.round(p.top)}px) translate(-50%, -100%)`;
        }
    };
    const showActivity = useRef<(c: WorldChanges) => void>(() => {});
    showActivity.current = (c) => {
        const engine = engineRef.current;
        const layer = activityLayer.current;
        // a burst too big for one answer reloads the map instead: nothing to point at
        if (!engine || !layer || !c.who || c.more) return;
        const byRevision = new Map(c.changes.map((ch) => [ch[0], ch]));
        for (const [revision, name] of c.who) {
            const ch = byRevision.get(revision);
            // only a block this page draws (its chunk is loaded) and that still stands
            if (!ch || !engine.has(ch[2], ch[3], ch[4])) continue;
            engine.flash({ x: ch[2], y: ch[3], z: ch[4] });
            if (!name) continue;
            const known = activity.current.get(name);
            if (known) clearTimeout(known.timer);
            const el = known?.el ?? document.createElement('span');
            if (!known) {
                el.className = 'world-activity-name';
                el.textContent = name;
                layer.appendChild(el);
            } else {
                // a new block of the same person: the label moves there and starts its life again
                el.style.animation = 'none';
                void el.offsetWidth;
                el.style.animation = '';
            }
            const timer = setTimeout(() => {
                el.remove();
                activity.current.delete(name);
            }, 7000);
            activity.current.set(name, { el, at: [ch[2], ch[3], ch[4]], timer });
        }
        placeActivity.current();
    };
    useEffect(
        () => () => {
            for (const a of activity.current.values()) clearTimeout(a.timer);
            activity.current.clear();
        },
        [],
    );
    placeMonument.current = () => {
        const el = monumentLabel.current;
        const at = monumentNow && engineRef.current?.screenOf(monumentNow.centre[0], WORLD.maxY + 4, monumentNow.centre[1]);
        if (!el) return;
        el.style.display = at ? '' : 'none';
        if (at) el.style.transform = `translate(${Math.round(at.left)}px, ${Math.round(at.top)}px) translate(-50%, -100%)`;
    };
    useEffect(() => {
        let off = false;
        let reading = false;
        let outlined: string | null | undefined;
        const read = async () => {
            if (reading || document.visibilityState === 'hidden') return;
            reading = true;
            try {
                const status = await fetchCommunity();
                if (off) return;
                setMonumentNow(status.active);
                const active = status.active?.slug ?? null;
                activeZone.current = status.active?.zone ?? null;
                engineRef.current?.setMachineZone(activeZone.current);
                if (outlined === active) return;
                const land = await fetchCommunityLand();
                if (off) return;
                outlined = active;
                reservedRuns.current = land.runs;
                setSharedLand(land);
                engineRef.current?.setReserved(land.runs);
                engineRef.current?.constructionFromNewest();
            } catch { /* retry on the next refresh */ }
            finally { reading = false; }
        };
        void read();
        const timer = setInterval(read, 60_000);
        document.addEventListener('visibilitychange', read);
        return () => {
            off = true;
            clearInterval(timer);
            document.removeEventListener('visibilitychange', read);
        };
    }, []);
    useEffect(() => placeMonument.current(), [monumentNow]);
    const treeInfo = (cell?: {x:number;z:number}): Notice | undefined => {
        if (cell && !tryingRef.current && !plantOpenRef.current) {
            const tree = plotTrees.find(p => p.x === cell.x && p.z === cell.z);
            if (tree) {
                const mine = home?.tree?.x === cell.x && home.tree.z === cell.z;
                const chars = mine ? state?.progress.chars : undefined;
                const stage = Math.max(tree.stage, treeStage(chars ?? 0));
                const next = TREE_STAGE_CHARS[stage + 1];
                const remaining = next !== undefined && chars !== undefined && treeStage(chars) === stage ? next - chars : undefined;
                return {
                    key: next === undefined ? 'world.plant.full' : remaining === undefined ? 'world.plant.threshold' : 'world.plant.remaining',
                    values: {
                        species: t(`world.plant.sp.${tree.species}`), stage: stage + 1, total: TREE_STAGE_CHARS.length,
                        next: next?.toLocaleString(), left: remaining?.toLocaleString(),
                    },
                    tone: 'info',
                };
            }
        }
    };
    onHover.current = (h, at, tree) => {
        if (at || !h) hoverTree.current = tree;
        const looking = live.current.mode === 'build' && !live.current.typeId;
        const info = looking ? treeInfo(hoverTree.current) : undefined;
        setTreeTip(prev => sameValue(prev, info ?? null) ? prev : info ?? null);
        lastHover.current = h;
        // a design tried on the map follows the pointer; building is paused while it is shown
        if (tryingRef.current) {
            const a = tryAnchorOf(h);
            if (a && !pinned && !starting) setTryAnchor((v) => (v && v.x === a.x && v.z === a.z && v.y === a.y ? v : a));
            return;
        }
        if (at) {
            const rect = stage.current?.getBoundingClientRect();
            cursor.current = { x: at.x - (rect?.left ?? 0), y: at.y - (rect?.top ?? 0) };
            if (tagEl.current) placeTag(tagEl.current);
        } else if (!h) cursor.current = null;
        if (info) {
            if (cursor.current) tipPos.current = cursor.current;
            if (tipEl.current) placeTip(tipEl.current);
            setTipId(null);
            host.current?.classList.add('interactive');
            preview(null);
            setHoverLine({ key: info.key, values: info.values, bad: false });
            return;
        }
        // looking around (no block chosen): the block under the cursor tells who built it and when
        // a hover re-run by the page (no pointer position, e.g. when the block's details arrive) keeps the tip where it is
        if (live.current.mode === 'build' && !live.current.typeId && h?.kind === 'block' && (at || cursor.current)) {
            if (at) {
                const rect = stage.current?.getBoundingClientRect();
                tipPos.current = { x: at.x - (rect?.left ?? 0), y: at.y - (rect?.top ?? 0) };
            }
            if (tipEl.current) placeTip(tipEl.current);
            setTipId((v) => (v === h.block.id ? v : h.block.id));
        } else setTipId((v) => (v === null ? v : null));
        // TG_013 stage 10: a piece that reacts to a click shows a pointer while looking around
        host.current?.classList.toggle('interactive', live.current.mode === 'build' && !live.current.typeId && h?.kind === 'block' && !!interactionOf(h.block.type));
        if (pending) return;
        preview(targetOf(h));
        // looking around (no block chosen): the cell under the pointer is named by its coordinates, to find a place by number
        if (live.current.mode === 'build' && !live.current.typeId) {
            setHoverLine(
                h?.kind === 'block'
                    ? { key: 'world.hover.look', values: { name: t(`worldBlocks.${h.block.type}`), x: h.block.x, y: h.block.y, z: h.block.z }, bad: false }
                    : h?.kind === 'water'
                      ? { key: 'world.hover.lookWater', values: { x: h.x, z: h.z }, bad: false }
                      : null,
            );
        }
    };
    const placeTip = (el: HTMLElement) => {
        const { x, y } = tipPos.current;
        const wide = (stage.current?.clientWidth ?? 0) - x < 260;
        el.style.transform = `translate(${wide ? x - 250 : x + 16}px, ${y + 18}px)`;
    };
    /** a tap with nothing chosen: the block's details beside the finger, kept until the next tap or a move of the view (a finger has no hover) */
    const tapTip = (h: Hover) => {
        lastHover.current = h;
        const rect = stage.current?.getBoundingClientRect();
        cursor.current = tipPos.current = { x: tapAt.current.x - (rect?.left ?? 0), y: tapAt.current.y - (rect?.top ?? 0) };
        setTipId(h?.kind === 'block' ? h.block.id : null);
    };
    onClick.current = (h, touch, cell) => {
        if (h && adminAsks.current && live.current.mode === 'build' && !live.current.typeId && !tryingRef.current && !plantOpenRef.current) {
            setAdminPlace(h.kind === 'block' ? { x: h.block.x, z: h.block.z } : { x: h.x, z: h.z });
            return;
        }
        const info = treeInfo(cell);
        if (info) { show(info); return; }
        // a click on the wall a name plaque hangs on (with no block chosen) reads the plaque: public and read-only
        if (h?.kind === 'block' && !live.current.typeId && !tryingRef.current) {
            const hit = plotPlaquesRef.current.find((p) => {
                const [dx, dz] = wallBehind(p.rot);
                return h.block.x === p.x + dx && h.block.y === p.y && h.block.z === p.z + dz;
            });
            if (hit) {
                setPlaqueKey(hit.key);
                return;
            }
        }
        // D196: looking around (nothing chosen), a click on a name board opens its text (read by anybody, written by the first account)
        if (h?.kind === 'block' && live.current.mode === 'build' && !live.current.typeId && !tryingRef.current && !plantOpenRef.current && isNameBoard(h.block.type) && h.block.id > 0) {
            setSignId(h.block.id);
            return;
        }
        // TG_013 stage 10: looking around (nothing chosen), a click on a piece that reacts plays its small local effect; a mailbox also tells
        // one fact (its own, random, the same for an hour). A tap still shows the block's details as before.
        if (h?.kind === 'block' && live.current.mode === 'build' && !live.current.typeId && !tryingRef.current && !plantOpenRef.current && interactionOf(h.block.type)) {
            const played = engineRef.current?.interact(h.block) ?? false;
            if (played && soundRef.current && !playClickSound(interactionOf(h.block.type)!)) playBlockSound('special');
            if (h.block.type === 'mailbox') {
                const fact = mailboxFactFor(h.block.id, mailboxFacts(towerSnapshot(), state?.figures));
                if (fact) show({ key: 'world.mailbox.fact', values: { label: t(`world.mailbox.${fact.key}`), value: fact.value.toLocaleString() }, tone: 'info' });
            }
            if (touch) tapTip(h);
            return;
        }
        if (plantOpenRef.current) {
            // a click on one of the highlighted yard cells chooses it as the tree's place (anything else is an ordinary click)
            const a = anchorOf(h);
            const spot = a ? plantSpotsRef.current.find((p) => p.x === a.x && p.z === a.z) : undefined;
            if (spot) {
                setPlantCell(spot);
                return;
            }
        }
        if (tryingRef.current) {
            const a = tryAnchorOf(h);
            if (a && !starting) {
                setTryAnchor(a);
                setPinned(fitAt(a)?.tone === 'ok');
            }
            return;
        }
        // a tap with nothing chosen looks at the block (touch has no pointer to hover with)
        if (touch && live.current.mode === 'build' && !live.current.typeId) {
            tapTip(h);
            return;
        }
        const target = targetOf(h);
        if (!target) return;
        if (touch) {
            // a tap only chooses; the button below confirms (no accidental change while moving the view)
            setPending(target);
            preview(target);
            return;
        }
        void act(target);
    };

    // the block under the cursor: its author and time, asked for once per block after a short pause
    useEffect(() => {
        if (tipId === null || isPendingId(tipId) || infos[tipId] || asked.current.has(tipId)) return;
        const timer = setTimeout(() => {
            asked.current.add(tipId);
            fetchWorldBlock(tipId)
                .then((info) => setInfos((m) => ({ ...m, [tipId]: info })))
                .catch((e) => {
                    if (e instanceof ApiRequestError && e.status === 404) setInfos((m) => ({ ...m, [tipId]: 'gone' }));
                    else asked.current.delete(tipId);
                });
        }, 220);
        return () => clearTimeout(timer);
    }, [tipId, infos]);

    // D211, D237: no home, building or sketch goes on what the shared buildings keep
    const noGo = inShared;
    const fitAt = (anchor: PlanAnchor) => {
        const engine = engineRef.current;
        if (!engine || !tryPlan) return null;
        const world: FitWorld = {
            at: (x, y, z, decorRot) => {
                const b = engine.blockInSlot(x, y, z, decorRot);
                return b ? { type: b.type, mine: isMine(b.id) } : undefined;
            },
            decorRots: engine.decorRots,
            ground: (x, z) => Boolean(blockType(engine.blockAt(x, 0, z)?.type ?? '')?.terrain),
            protectedPlot: (x, z) => protectedPlots.current.some(([l, t, r, b]) => x >= l && x <= r && z >= t && z <= b),
            reserved: (x, z) => noGo(x, z),
            known: (x, z) => syncRef.current?.isLoaded(chunkOf(x), chunkOf(z)) ?? false,
        };
        return evaluateFit(tryPlan, anchor, world, balanceNow);
    };
    tryKeys.current = { rotate: rotateTry, cancel: returnToIdeas, nudge: nudgeTry };
    // the design tried on the map is checked against the loaded world when it moves, turns or the balance changes, and once a second
    // while shown (a block placed by somebody else may now be in the way); local reads only
    const balanceNow = state?.wallet.balance ?? 0;
    useEffect(() => {
        const engine = engineRef.current;
        if (!tryPlan || !tryAnchor || !engine) return;
        const refit = () => {
            const report = fitAt(tryAnchor);
            if (!report) return;
            if (report.tone !== 'ok') setPinned(false);
            setTryReport((prev) => (sameValue(prev, report) ? prev : report));
            engine.setPlanGhost({ blocks: report.ghost, marks: report.marks.map(m => m.tone === 'warn' ? { ...m, tone: 'bad' as const } : m), tone: report.missingLand ? 'bad' : report.tone });
        };
        refit();
        const timer = setInterval(() => document.visibilityState === 'visible' && refit(), 1000);
        return () => clearInterval(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [tryPlan, tryAnchor, balanceNow]);
    // TG_013 stage 5: the guide reads the loaded world around its plan (local reads only, never a server call) when the balance changes, the
    // person edits the guide, and once a second while shown; a block of anybody's, an undo or a rollback is simply what is standing now
    const guideMode = guideSettings.mode;
    const guideLayer = guideSettings.layer;
    const guideActive = guidePlan !== null && guideAnchor !== null && !tryTarget;
    const guideWorld = (engine: WorldEngine): FitWorld => ({
        at: (x, y, z, decorRot) => {
            const b = engine.blockInSlot(x, y, z, decorRot);
            // an own build still waiting for the server's answer counts as placed: it is this person's (a refused one simply disappears),
            // and the guide never finishes while a change is in flight
            return b ? { type: b.type, mine: isPendingId(b.id) || isMine(b.id) } : undefined;
        },
        decorRots: engine.decorRots,
        ground: (x, z) => Boolean(blockType(engine.blockAt(x, 0, z)?.type ?? '')?.terrain),
        reserved: inShared,
        known: (x, z) => syncRef.current?.isLoaded(chunkOf(x), chunkOf(z)) ?? false,
    });
    useEffect(() => {
        if (!ideasOpen || !state?.signedIn || !projects.items.length) return;
        const reconcile = () => {
            const engine = engineRef.current;
            const book = projectsNow.current;
            if (!engine || inFlight.current.size) return;
            const world = guideWorld(engine);
            const active = book.active === null ? null : book.items[book.active];
            const items = book.items.filter((project, index) => {
                // The active guide handles its own completion, including its notice and celebration.
                if (index === book.active && guideActive) return true;
                const idea = IDEAS.find(candidate => candidate.id === project.id);
                if (!idea) return true;
                const plan = applyPalette(ideaTry(idea, project.rot), project.palette);
                return guideView(plan, project.anchor, world, 0, 'hidden', null).next.kind !== 'done';
            });
            if (items.length === book.items.length) return;
            const index = active ? items.indexOf(active) : -1;
            saveProjects({ items, active: index < 0 ? null : index });
        };
        reconcile();
        const timer = setInterval(reconcile, 1000);
        return () => clearInterval(timer);
        // Reconcile the current saved projects against live map data without opening their guides.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [ideasOpen, state?.signedIn, projects.items, guideActive]);
    restoreProject.current = (id) => {
        const finished = completedProjects.current.get(id);
        completedProjects.current.delete(id);
        if (!finished || finished.expires < Date.now()) return;
        const book = projectsNow.current;
        if (!state?.signedIn || book.items.length + Number(unfinishedHome) >= 2) return;
        saveProjects({ items: [...book.items, finished.project], active: book.active ?? (guidedHome ? null : book.items.length) });
        show(null);
    };
    useEffect(() => {
        const engine = engineRef.current;
        if (!engine) return;
        if (!guideActive || !guidePlan || !guideAnchor) {
            if (!tryingRef.current) engine.setPlanGhost(null);
            engine.setWrongBlocks([]);
            setGuideSeen(null);
            return;
        }
        let previousBlocked: GuideView['next'] | null = null;
        let finished = false;
        const read = () => {
            if (finished) return;
            const world = guideWorld(engine);
            const view = guideView(guidePlan, guideAnchor, world, balanceNow, guideMode, guideLayer);
            const next = view.next;
            if (next.kind === 'done' && ordinaryGuide && projects.active !== null && !inFlight.current.size) {
                finished = true;
                const last = projectBuild.current;
                projectBuild.current = null;
                engine.setPlanGhost(null);
                setGuideSeen(null);
                setMilestone(false);
                const current = projectsNow.current;
                saveProjects({ items: current.items.filter(item => item !== ordinaryGuide), active: null });
                show({ key: 'world.guide.finished', tone: 'info' });
                if (last && last.project.id === ordinaryGuide.id && last.project.rot === ordinaryGuide.rot
                    && sameValue(last.project.anchor, ordinaryGuide.anchor) && engine.blockById(last.id)) {
                    if (savedProject?.kind === 'idea' && savedProject.id === ordinaryGuide.id) projectGoal.set(null);
                    const now = Date.now();
                    for (const [id, entry] of completedProjects.current) if (entry.expires < now) completedProjects.current.delete(id);
                    completedProjects.current.set(last.id, { project: ordinaryGuide, expires: now + WORLD.freeRemovalMs + WORLD.freeRemovalGraceMs });
                    const spot = { x: guideAnchor.x, y: Math.min(63, liftOf(guidePlan, guideAnchor) + guidePlan.size.height + 3), z: guideAnchor.z };
                    const fallback = { id: `local:${last.id}`, ...spot };
                    void worldBuildCelebration({ actionId: last.id, ...spot })
                        .then(({ event }) => { if (engine.blockById(last.id)) engine.playBuildCelebration(event ?? fallback); })
                        .catch(() => { if (engine.blockById(last.id)) engine.playBuildCelebration(fallback); });
                }
                return;
            }
            const display = (next.kind === 'done' && !!ordinaryGuide) || (next.kind === 'blocked' && !sameValue(previousBlocked, next))
                ? { ...view, next: { kind: 'loading' as const, x: guideAnchor.x, z: guideAnchor.z } }
                : view;
            previousBlocked = next.kind === 'blocked' ? next : null;
            setGuideSeen((prev) => (sameValue(prev, display) ? prev : display));
            // one layer may be shown alone: the tile under its furniture is then found in the whole plan
            const planned = new Map(view.report.ghost.map((b) => [`${b.x},${b.y},${b.z}`, b.type]));
            engine.setPlanGhost({ blocks: view.ghost, marks: [], tone: 'ok', wants: (x, y, z) => planned.get(`${x},${y},${z}`) });
            engine.setWrongBlocks(view.report.wrong);
            // the yard cells a tree could stand in: ground, nothing in the reserved column (read from the loaded chunks)
            if (!ordinaryGuide && guidePlan.treeCells.length) {
                const [pcx, pcz] = centreOf(guidePlan);
                const spots = guidePlan.treeCells
                    .map(([x, z]) => ({ x: x + guideAnchor.x - pcx, z: z + guideAnchor.z - pcz }))
                    .filter((p) => world.known(p.x, p.z) && world.ground(p.x, p.z) && !world.reserved(p.x, p.z) && !Array.from({ length: TREE_CLEAR_HEIGHT }, (_, i) => world.at(p.x, i + 1, p.z)).some(Boolean));
                setPlantSpots((prev) => (sameValue(prev, spots) ? prev : spots));
            }
        };
        read();
        const timer = setInterval(() => document.visibilityState === 'visible' && read(), 1000);
        return () => {
            clearInterval(timer);
            engine.setWrongBlocks([]);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [guideActive, guidePlan, guideAnchor, balanceNow, guideMode, guideLayer, ideasOpen]);
    // coming back from practising: one dismissible note when the whole remaining cost has become affordable since leaving
    useEffect(() => {
        if (!guideSeen) return;
        const back = store.get<{ balance: number; remaining: number } | null>(GUIDE_BACK_KEY, null);
        if (!back) return;
        store.set(GUIDE_BACK_KEY, null);
        if (back.balance < back.remaining && balanceNow >= guideSeen.report.cost.total && guideSeen.report.cost.total > 0) setMilestone(true);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [guideSeen !== null]);
    // the planting step is open while the structure stands (the guide's last step): the map shows the valid cells and the chosen tree
    const plantOpen = guideActive && !ordinaryGuide && guideSeen?.next.kind === 'tree' && !!guidedHome;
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
    // TG_013 stage 11: the statistics tower. The site comes from the server; the screens rotate through the figures every few seconds and are
    // redrawn only when the shown text changes. A hidden tab neither polls nor redraws; stale figures show a dash.
    useEffect(() => {
        if (!state || loading || failed) return;
        let metric = 0;
        let alive = true;
        const draw = () => {
            const engine = engineRef.current;
            const snap = towerSnapshot();
            if (!engine || !snap.data) return;
            engine.setTower(snap.data.site);
            if (!snap.data.site) return;
            const sum = snap.data.summary;
            const m = TOWER_METRICS[metric % TOWER_METRICS.length]!;
            const ok = !!sum && !snap.stale;
            engine.setTowerScreen({
                title: t(ok ? `world.tower.${m}` : 'world.tower.unavailable'),
                value: ok ? sum[m] : null,
                footer: t(m === 'charsTotal' ? 'world.tower.footerTotal' : 'world.tower.footerDay'),
            });
        };
        const poll = () => {
            if (document.hidden) return;
            void refreshTower().then(() => alive && draw());
        };
        poll();
        const fetchTimer = window.setInterval(poll, TOWER.refreshMs);
        const turnTimer = window.setInterval(() => {
            if (document.hidden) return;
            metric += 1;
            draw();
        }, 6000);
        return () => {
            alive = false;
            window.clearInterval(fetchTimer);
            window.clearInterval(turnTimer);
        };
    }, [state === null, loading, failed, t]);
    const plantOpenRef = useRef(false);
    plantOpenRef.current = plantOpen;
    const practiseFromGuide = () => {
        if (guideSeen) store.set(GUIDE_BACK_KEY, { balance: balanceNow, remaining: guideSeen.report.cost.total });
        onNavigate('/');
    };
    /** the first placed block the plan does not accept: the camera goes there and the red frame flashes */
    const showWrong = () => {
        const w = guideSeen?.report.wrong[0];
        if (!w) return;
        const engine = engineRef.current;
        engine?.setView({ x: w.x, z: w.z });
        engine?.flash({ x: w.x, y: w.y, z: w.z });
    };
    const guideNext = guideSeen?.next.kind === 'block' ? (guideChoice.chosen ?? guideSeen.next) : guideSeen?.next;
    const showNext = () => {
        const nx = guideNext;
        if (!nx || !('x' in nx)) return;
        const engine = engineRef.current;
        engine?.setView({ x: nx.x, z: nx.z });
        if (nx.kind === 'loading') return;
        engine?.flash({ x: nx.x, y: nx.kind === 'land' ? 0 : nx.y, z: nx.z });
        if (nx.kind === 'block') {
            if (typeId !== nx.type || mode !== 'build') choose(nx.type);
            if (blockType(nx.type)?.rotatable && !lockOf(nx.type)) setRot(nx.rot);
        }
    };
    // D211: the community idea, on the map for everybody until it is finished or the person leaves it
    const community = useCommunityIdea(engineRef, (x, z) => syncRef.current?.isLoaded(chunkOf(x), chunkOf(z)) ?? false, Boolean(state && !loading && !failed));
    // D226: the task of the day offers the shared building only while there is one
    const sharing = community.loaded ? Boolean(community.idea) : undefined;
    useEffect(() => setSharedBuild(sharing), [sharing]);
    const pickCommunity = (type: string, rotation: number) => {
        if (typeId !== type || mode !== 'build') choose(type);
        if (blockType(type)?.rotatable && !lockOf(type)) setRot(rotation);
    };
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
    // the plots in view: read when the world is ready, after a start and once a minute while the tab is visible
    useEffect(() => {
        if (!state || loading || failed) return;
        refreshPlots.current();
        const timer = setInterval(() => document.visibilityState === 'visible' && refreshPlots.current(), 60_000);
        return () => clearInterval(timer);
    }, [state === null, loading, failed, homeKey]);
    // leaving the page or cancelling frees the temporary picture
    useEffect(() => () => engineRef.current?.setPlanGhost(null), []);
    // a design kept through signing in comes back, rechecked against the world as it is now (a day at most)
    useEffect(() => {
        if (!state || loading || failed) return;
        const kept = store.get<{ target: TryTarget; at: PlanAnchor | null; rot: number; when: number } | null>(TRY_KEY, null);
        if (!kept) return;
        store.set(TRY_KEY, null);
        if (Date.now() - kept.when < 24 * 3600_000 && kept.target && (kept.target.kind === 'home' || IDEAS.some((i) => i.id === (kept.target as { id: string }).id))) startTry(kept.target, kept.at ?? undefined, kept.rot);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [state?.signedIn, loading, failed, state === null]);

    // the preview follows a change of tool, block or rotation
    useEffect(() => {
        if (pending) preview(pending);
        // a block taken in hand after a tap draws no preview at the tapped cell
        else onHover.current(touch && typeId ? null : lastHover.current);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [mode, typeId, rot, state?.wallet.balance, infos, adminOn]);

    useEffect(() => {
        const engine = engineRef.current;
        if (!engine) return;
        // a browser drawing on the CPU (hardware acceleration off): simple graphics unless the person chose a look, and a word on why it is slow
        if (!softwareChecked.current) {
            softwareChecked.current = true;
            if (engine.softwareRendering) {
                show({ key: 'world.softwareRender', tone: 'info' });
                if (store.get<string | null>(QUALITY_KEY, null) === null && quality === 'beautiful') {
                    setQuality('simple');
                    return;
                }
            }
        }
        engine.setQuality(quality);
        engine.onSlow = () => {
            setQuality('simple');
            show({ key: 'world.slowSwitched', tone: 'info' });
        };
    }, [quality, state, show, setQuality]);

    useEffect(() => {
        engineRef.current?.setDragMode(dragRotate ? 'rotate' : 'pan');
        store.set(DRAG_KEY, dragRotate);
    }, [dragRotate, state]);

    // the Easter egg "type what you see": the letters typed lately and the words spelled in letter blocks in view (re-read every 1.5 s at most)
    const typed = useRef({ buffer: '', at: 0, words: [] as LetterWord[], read: 0, cells: new Map<string, { x: number; y: number; z: number; rot: number; type: string }>() });
    /** a letter typed while looking around; true when it continues or ends a word in view (its hotkey, if any, is then left alone) */
    const typeLetter = (ch: string): boolean => {
        const engine = engineRef.current;
        if (!engine) return false;
        const now = performance.now();
        const st = typed.current;
        if (now - st.at > 2000) st.buffer = '';
        st.at = now;
        st.buffer = (st.buffer + ch).slice(-WORD_BUFFER);
        if (now - st.read > 1500) {
            const cells = engine.letterCellsInView();
            st.cells = new Map(cells.map((c) => [`${c.x},${c.y},${c.z}`, c]));
            st.words = letterWords(cells);
            st.read = now;
        }
        if (!st.words.length) return false;
        const { match, started } = typedWord(st.buffer, st.words);
        if (!match) return started;
        st.buffer = '';
        explorer.word(match.word);
        engine.playWord(match.cells.map((c) => st.cells.get(`${c.x},${c.y},${c.z}`)!).filter(Boolean));
        if (soundRef.current) playWordSound(match.word.length);
        return true;
    };

    // keys: R turns the block, B builds and X destroys where the pointer is (from the other tool the first press switches), Escape drops a
    // chosen cell, Ctrl+Z undoes
    useEffect(() => {
        // Shift changes the build target to the cell under the block: the preview follows it at once
        const onShift = (e: KeyboardEvent) => {
            if (e.key !== 'Shift' || shiftRef.current === (e.type === 'keydown')) return;
            shiftRef.current = e.type === 'keydown';
            onHover.current(lastHover.current);
        };
        window.addEventListener('keydown', onShift);
        window.addEventListener('keyup', onShift);
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && live.current.ideasOpen) {
                setIdeasOpen(false);
                e.preventDefault();
                return;
            }
            if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || (e.target instanceof HTMLElement && e.target.isContentEditable)) return;
            // by the key's place, so it works in any keyboard layout
            if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === 'KeyZ') {
                if (takeBackRef.current()) e.preventDefault();
                return;
            }
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            const k = worldKey(e);
            // the Easter egg: typing a word spelled with letter blocks in view makes them light up (by the key's place: any layout)
            if (!tryingRef.current && !live.current.typeId && live.current.mode === 'build' && /^Key[A-Z]$/.test(e.code) && !e.repeat && typeLetter(e.code.slice(3).toLowerCase())) {
                e.preventDefault();
                return;
            }
            if (tryingRef.current) {
                const arrows: Record<string, [number, number]> = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] };
                if (k === 'r') tryKeys.current.rotate();
                else if (k === 'escape') tryKeys.current.cancel();
                else if (arrows[k]) tryKeys.current.nudge(...arrows[k]!);
                else return;
                e.preventDefault();
                return;
            }
            if (k === 'r' && live.current.typeId && blockType(live.current.typeId)?.rotatable) setRot((v) => (v + 1) % 4);
            else if (k === 'b' || k === 'x') {
                const tool = toolOf(k, e.repeat);
                if (tool) keyActRef.current(tool);
            }
            else if (k === 'escape') {
                // Esc lets go of everything: back to the looking cursor
                setPending(null);
                engineRef.current?.setGhost(null);
                releaseRef.current();
            } else return;
            e.preventDefault();
        };
        window.addEventListener('keydown', onKey);
        return () => {
            window.removeEventListener('keydown', onKey);
            window.removeEventListener('keydown', onShift);
            window.removeEventListener('keyup', onShift);
        };
    }, []);

    // ---------- the palette ----------

    const name = useCallback((id: string) => t(`worldBlocks.${id}`), [t]);
    const shown = useMemo(() => {
        const q = search.trim().toLowerCase();
        const found = BLOCK_TYPES.filter(
            (b) =>
                b.sale !== false &&
                // a secret block shows only for its exact word (the TypeGuru Easter egg)
                (!group || matchesGroup(b.id, group)) &&
                (b.secret ? q === b.secret : q ? name(b.id).toLowerCase().includes(q) || b.id.includes(q) : category === 'all' || b.tab === category),
        );
        // in the order of the tabs (the unique pieces and then the rare ones, D191, come late), a tab's headings together (D199)
        const tabs: string[] = PALETTE_GROUPS.flatMap((g) => g.tabs);
        const sub = (b: (typeof found)[number]) => (b.sub ? SUB_ORDER.indexOf(b.sub) : -1);
        return found.map((b, i) => [b, i] as const)
            .sort((x, y) => tabs.indexOf(x[0].tab) - tabs.indexOf(y[0].tab) || sub(x[0]) - sub(y[0]) || x[1] - y[1]).map(([b]) => b);
    }, [search, category, name, group]);
    useEffect(() => {
        iconWish.current = {
            first: [...(typeId ? [typeId] : []), ...(paletteOpen ? recent : [])],
            list: paletteOpen ? shown.map((block) => block.id) : [],
        };
        wakeIcons.current();
    }, [typeId, paletteOpen, recent, shown]);
    // which cards are on the screen, for the order their pictures are drawn in (the cards change only with the list)
    useEffect(() => {
        const cards = gridRef.current?.querySelectorAll<HTMLElement>('[data-block]');
        if (!cards?.length) return;
        const inView = cardsInView.current;
        const watch = new IntersectionObserver((entries) => {
            for (const card of entries) {
                const id = (card.target as HTMLElement).dataset.block!;
                if (card.isIntersecting) inView.add(id);
                else inView.delete(id);
            }
        });
        for (const card of cards) watch.observe(card);
        return () => {
            watch.disconnect();
            inView.clear();
        };
    }, [shown, paletteOpen]);
    const selected = typeId ? blockType(typeId) : undefined;
    const wallet = state?.wallet ?? EMPTY_WALLET;
    // the block cards change only with the list, the choice, the pictures or the balance: not on every move of the pointer over the map
    const chooseRef = useRef<(id: string) => void>(() => {});
    const balance = wallet.balance;
    const progress = state?.progress ?? NO_PROGRESS;
    const grid = useMemo(
        () => (
            <div className="world-grid" ref={gridRef} role="listbox" aria-label={t('world.blocksLabel')}>
                {shown.map((b, i) => (
                    <Fragment key={b.id}>
                        {/* D199: the headings inside a tab (a plant for a room or for outside, wall pieces and furniture) */}
                        {b.sub && !search && category !== 'all' && (b.sub !== shown[i - 1]?.sub || b.tab !== shown[i - 1]?.tab) && (
                            <div className="world-subcat" role="presentation">
                                {t(`world.sub.${b.sub}`)}
                            </div>
                        )}
                        <button
                            type="button"
                            role="option"
                            aria-selected={b.id === typeId}
                            className={`world-card${b.theme ? ` world-card-theme-${b.theme}` : ''}${b.id === typeId && mode === 'build' ? ' on' : ''}${!adminOn && ((isSpecial(b) && !isUnlocked(b, progress)) || (b.letters && !letterPayment(albumHave, b.letters))) ? ' locked' : ''}`}
                            onClick={() => chooseRef.current(b.id)}
                            data-testid={`block-${b.id}`}
                            data-block={b.id}
                        >
                            {icons[b.id] ? <img src={icons[b.id]} alt="" /> : <span className="world-icon-empty" />}
                            {b.theme && <span className="world-card-theme" title={t(`world.theme.${b.theme}`)} aria-label={t(`world.theme.${b.theme}`)} />}
                            <span className="world-card-name">{name(b.id)}</span>
                            {b.letters ? (
                                // D191: the letters it costs, in their own colour; how many different ones is in the hint
                                <span
                                    className={`world-card-price world-card-letters${adminOn || letterPayment(albumHave, b.letters) ? '' : ' short'}`}
                                    title={t('world.rare.price', { total: fmt(b.letters.total), kinds: fmt(b.letters.kinds) })}
                                >
                                    {fmt(b.letters.total)}
                                </span>
                            ) : isSpecial(b) && !adminOn && !isUnlocked(b, progress) ? (
                                <span className="world-card-price world-card-lock">
                                    <i className="pi pi-lock" aria-hidden="true" /> {(({ key, values }) => t(key, values))(lockShort(b, fmt))}
                                </span>
                            ) : (
                                <span className={`world-card-price${balance < b.cost ? ' short' : ''}`}>{fmt(b.cost)}</span>
                            )}
                        </button>
                    </Fragment>
                ))}
                {shown.length === 0 && <p className="muted">{t('world.searchEmpty')}</p>}
            </div>
        ),
        [shown, search, category, typeId, mode, icons, name, balance, progress, adminOn, fmt, t, albumHave],
    );
    const figures = state?.figures;
    const albumHintKey = state?.signedIn && state.albumHintKey && !editedWorld
        && state.wallet.built === 0 && state.wallet.earned === 0
        ? ALBUM_HINT_PREFIX + state.albumHintKey : null;
    useEffect(() => {
        if (!albumHintKey || loading || failed || albumOpen || albumSeen.current) {
            setAlbumHintActive(false);
            return;
        }
        let timer: number | undefined;
        const showHint = () => {
            if (document.hidden || store.get(albumHintKey, false)) return;
            store.set(albumHintKey, true);
            setAlbumHintActive(true);
            timer = window.setTimeout(() => setAlbumHintActive(false), ALBUM_HINT_MS);
            document.removeEventListener('visibilitychange', showHint);
        };
        document.addEventListener('visibilitychange', showHint);
        showHint();
        return () => {
            document.removeEventListener('visibilitychange', showHint);
            window.clearTimeout(timer);
        };
    }, [albumHintKey, loading, failed, albumOpen]);
    const guestRemaining = Math.max(0, WORLD_GUEST_BUILD_LIMIT - (state?.wallet.built ?? 0));
    // Ideas can be previewed even before the first points are earned.
    const homeInviteEligible = !previewIdeas && !PreviewHome && !previewDaily && (previewWelcome || (state?.canEdit && (state.mode !== 'read_only' || adminOn)
        && (state.signedIn ? !!home && (home.status === 'none' || home.expired) : guestRemaining > 0)
        && !editedWorld && !inviteDismissed && !directLink.current))
        && !full && !ordinaryGuide
        && !loading && !failed && !firstBlock && !notice && !ideasOpen && !warnDestroy
        && !tryTarget && !typeId && mode !== 'destroy' && !homePanel && !plaqueKey && signId === null && !adminOpen && !reportOpen && !albumOpen;

    const ideasBusy = !!(loading || failed || firstBlock || warnDestroy || ideasOpen || tryTarget || typeId
        || mode === 'destroy' || homePanel || plaqueKey || signId !== null || adminOpen || reportOpen || albumOpen || guideActive
        || recapVisible || help || details || directLink.current);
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
    /** back to looking around; the card keeps no focus ring (a key press would otherwise show it as if still chosen) */
    const release = () => {
        setTypeId(null);
        setMode('build');
        const el = document.activeElement;
        if (el instanceof HTMLElement && el.closest('.world-palette')) el.blur();
    };
    const filterBlocks = (next: BlockGroup | null, yard: Suggestion | null = null) => {
        release();
        setPaletteOpen(true);
        setCategory('all');
        setSearch('');
        setTaskGroup(next);
        setYardGroup(yard);
    };
    // D211: a material's name in a task or a guide goes into the palette's search
    const searchFor = (label: string) => {
        release();
        setPaletteOpen(true);
        setCategory('all');
        setTaskGroup(null);
        setYardGroup(null);
        setSearch(label);
    };
    const findHomeBlock = (id: Suggestion) => {
        if (home?.plot && !PreviewHome) goToPlot(home.plot);
        setHomePanel(false);
        // one block: its name goes into the search; a group of blocks filters as before
        const ids = groupTypes(id);
        if (ids.length === 1) searchFor(t(`worldBlocks.${ids[0]}`));
        else filterBlocks(null, id);
    };
    releaseRef.current = release;
    // a click on the chosen block lets go of it (back to looking around)
    chooseRef.current = (id: string) => choose(id);
    const choose = (id: string) => {
        if (id === live.current.typeId && live.current.mode === 'build') {
            release();
            return;
        }
        // D167: a locked piece is not taken in hand: the notice says what opens it. The progress may have grown in another tab since the
        // page opened: it is read again once (two rows) before saying no
        const lock = lockOf(id);
        if (lock) {
            void fetchWorldState()
                .then((fresh) => {
                    setState((s) => (s ? { ...s, progress: fresh.progress } : s));
                    const still = lockOf(id, fresh);
                    if (still) return show(still);
                    // the ref follows the state only on the next render: set it now, so the choice below sees the piece open
                    if (live.current.state) live.current.state = { ...live.current.state, progress: fresh.progress };
                    choose(id);
                })
                .catch(() => show(lock));
            return;
        }
        setTypeId(id);
        setMode('build');
        if (!blockType(id)?.rotatable) setRot(0);
    };

    const centre = () => engineRef.current?.setView({ x: 0, z: 0 });
    /** D218: to the newest building of the world (the server leaves out a lone block) */
    const lastBuild = async () => {
        const engine = engineRef.current;
        const sync = syncRef.current;
        if (!engine || !sync) return;
        try {
            const at = await fetchWorldLastBuild();
            if (at) await goHome(engine, sync, [at.x, at.z]);
            else show({ key: 'world.lastBuildNone', tone: 'info' });
        } catch {
            show({ key: 'world.errors.NETWORK', tone: 'bad' });
        }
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
        <section className="world" data-testid="world" onMouseDown={keepFocusOff}>
            <WorldBar figures={figures} online={online} wallet={wallet} fmt={fmt} details={details} onToggleDetails={() => setDetails((v) => !v)} onPractice={() => onNavigate('/')} />

            <div className={`world-main${paletteOpen ? '' : ' world-main-wide'}`}>
                <aside className="world-palette" aria-label={t('world.paletteLabel')}>
                    <div className="world-modes" role="radiogroup" aria-label={t('world.modeLabel')}>
                        <button
                            type="button"
                            role="radio"
                            aria-checked={mode === 'build'}
                            className={`world-mode${mode === 'build' ? ' on' : ''}`}
                            onClick={() => setMode('build')}
                            title={`${t('world.build')} (B)`}
                        >
                            <i className="pi pi-hammer" aria-hidden="true" /> {t('world.build')}
                        </button>
                        <button
                            type="button"
                            role="radio"
                            aria-checked={mode === 'destroy'}
                            className={`world-mode world-mode-destroy${mode === 'destroy' ? ' on' : ''}`}
                            onClick={toDestroy}
                            title={`${t('world.destroy')} (X)`}
                        >
                            <i className="pi pi-pickaxe" aria-hidden="true" /> {t('world.destroy')}
                        </button>
                        <button
                            type="button"
                            className="world-collapse"
                            onClick={() => setPaletteOpen((v) => !v)}
                            aria-expanded={paletteOpen}
                            aria-label={t('world.togglePalette')}
                        >
                            <i className={`pi ${paletteOpen ? 'pi-chevron-up' : 'pi-chevron-down'}`} aria-hidden="true" />
                        </button>
                    </div>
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
                            {!group && <WorldCategories category={category} searching={!!search} onPick={(c) => { setTaskGroup(null); setCategory(c); setSearch(''); }} />}
                            {!group && recent.length > 0 && !search && (
                                <WorldRecent ids={recent} chosen={mode === 'build' ? typeId : null} icons={icons} name={name} onPick={choose} />
                            )}
                            {grid}
                        </>
                    )}
                </aside>

                <div className="world-stage" ref={stage}>
                    <div className="world-activity" ref={activityLayer} aria-hidden="true" />
                    {monumentNow && (
                        <div className="world-monument" ref={monumentLabel} aria-hidden="true">
                            <span className="world-monument-name">{t('community.title')}</span>
                            <span className="world-monument-bar">
                                <span style={{ width: `${Math.min(100, (monumentNow.placed / monumentNow.total) * 100)}%` }} />
                            </span>
                            <span className="world-monument-pct">{((monumentNow.placed / monumentNow.total) * 100).toFixed(2)}%</span>
                        </div>
                    )}
                    <div
                        ref={host}
                        onPointerDownCapture={(e) => { tapAt.current = { x: e.clientX, y: e.clientY }; }}
                        className={`world-view${mode === 'destroy' ? ' destroying' : mode === 'build' && !typeId ? ' looking' : ''}`}
                        role="application"
                        aria-label={t('world.viewLabel')}
                    />
                    {/* on a touch screen the map takes every drag: these side strips scroll the page instead */}
                    <div className="world-scroll-edge world-scroll-edge-left" aria-hidden="true" />
                    <div className="world-scroll-edge world-scroll-edge-right" aria-hidden="true" />
                    {ideasOpen && engineRef.current && <div className="world-ideas-backdrop" aria-hidden="true" onClick={() => setIdeasOpen(false)} />}
                    {cut && (
                        <div className="world-cut" role="group" aria-label={t('world.cut.button')} ref={cutPanel} title={t('world.cut.layer', { layer: cut.y })}>
                            <button type="button" className="world-notice-close" onClick={() => setCut(null)} title={t('world.cut.off')} aria-label={t('world.cut.off')}>
                                ×
                            </button>
                            <input
                                type="range"
                                min={0}
                                max={cut.max}
                                step={1}
                                value={cut.y}
                                onChange={(e) => setCut({ y: Number(e.target.value), max: cut.max })}
                                aria-label={t('world.cut.layer', { layer: cut.y })}
                                aria-valuetext={t('world.cut.layer', { layer: cut.y })}
                            />
                            <span className="world-cut-value" aria-hidden="true">{cut.y}</span>
                        </div>
                    )}
                    {mapOpen && state && engineRef.current && <WorldMiniMap engine={engineRef.current} subscribe={subscribeMap} onClose={() => setMapOpen(false)} homeAt={home && hasHome && home.plot ? plotCentre(home.plot) : null} />}
                    {/* the block's details come a moment later: nothing is shown until then (a "Loading" here blinked at every stop of the view) */}
                    {(treeTip || (tipId !== null && infos[tipId])) && (
                        <div
                            className="world-tip"
                            role="status"
                            ref={(el) => {
                                tipEl.current = el;
                                if (el) placeTip(el);
                            }}
                        >
                            {(() => {
                                if (treeTip) return <span data-testid="world-tree-tip">{t(treeTip.key, treeTip.values ?? {})}</span>;
                                if (tipId === null) return null;
                                const info = infos[tipId];
                                if (info === 'gone') return <span className="muted">{t('world.info.gone')}</span>;
                                if (!info) return null;
                                return (
                                    <>
                                        <strong>{t(`worldBlocks.${info.type}`)}</strong>
                                        <span>
                                            {info.admin
                                                ? t('world.info.admin')
                                                : info.community
                                                ? info.creatorName
                                                    ? t('world.info.communityBy', { name: info.creatorName })
                                                    : t('world.info.communityGuest')
                                                : info.creatorName
                                                ? t('world.info.by', { name: info.creatorName })
                                                : info.guest
                                                ? t('world.info.guest')
                                                : info.island
                                                  ? t('world.info.island')
                                                  : t('world.info.unknown')}
                                        </span>
                                        {info.open && <span>{t('world.info.open')}</span>}
                                        {!info.island && (
                                            <span className="muted">
                                                {new Date(info.createdAt).toLocaleString(currentLocale(), { dateStyle: 'medium', timeStyle: 'short' })}
                                            </span>
                                        )}
                                    </>
                                );
                            })()}
                        </div>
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
                        <div className="world-overlay world-loading" role="status" aria-live="polite">
                            <span>
                                {loading.step === 'connect'
                                    ? t('world.loadingSteps.connect')
                                    : loading.step === 'map'
                                      ? t('world.loadingSteps.map')
                                      : t('world.loadingSteps.draw')}
                            </span>
                            <span className="world-loading-bar" aria-hidden="true">
                                <span style={{ width: `${Math.round(loading.share * 100)}%` }} />
                            </span>
                        </div>
                    )}
                    {failed === 'load' && <div className="world-overlay">{t('world.errors.NETWORK')}</div>}
                    {state && state.figures.land === 0 && <div className="world-empty">{t('world.empty')}</div>}
                    {state && !state.signedIn && (
                        <div className="world-guest">
                            {/* owner (2026-12-19): with too few points to build, say how to get them before a block is chosen in vain */}
                            {guestRemaining && wallet.balance < GUEST_PRACTICE_BELOW ? (
                                <>
                                    <span>{t('world.guestPractice')}</span>
                                    <button type="button" className="btn btn-primary" onClick={() => onNavigate('/')}>
                                        <i className="pi pi-keyboard" aria-hidden="true" /> {t('world.practice')}
                                    </button>
                                </>
                            ) : (
                                <>
                                    <span>{guestRemaining ? t('world.guestBlocks', { n: fmt(guestRemaining) }) : t('world.guestLimit')}{wallet.built > 0 && <> {t('world.guestKeep', { n: CARE.guestDays })}</>}</span>
                                    <button type="button" className="btn btn-primary" onClick={() => onNavigate('/login')}>
                                        {t('common.logIn')}
                                    </button>
                                </>
                            )}
                        </div>
                    )}
                    {state?.blocked && (
                        <div className="world-guest world-banned" role="status">
                            <i className="pi pi-ban" aria-hidden="true" /> <span>{t('world.banned')}</span>
                        </div>
                    )}
                    <div className="world-admin-tools">
                        <button
                            type="button"
                            className={`btn world-album-open${albumHintActive && albumHintKey ? ' world-album-hint' : ''}`}
                            onClick={() => {
                                albumSeen.current = true;
                                if (albumHintKey) store.set(albumHintKey, true);
                                setAlbumOpen(true);
                            }}
                            aria-haspopup="dialog"
                            title={t('world.album.title')}
                        >
                            <i className="pi pi-book" aria-hidden="true" /> <span className="world-tool-label">{t('world.album.button')}</span>
                        </button>
                        <button type="button" className="btn world-explorer-open" onClick={() => setExplorerOpen(true)} aria-haspopup="dialog" title={t('world.explorer.title')}>
                            <i className="pi pi-compass" aria-hidden="true" /> <span className="world-tool-label">{t('world.explorer.button')}</span>
                        </button>
                        {state?.admin && (
                            <>
                                <button
                                    type="button"
                                    className={`btn world-toggle${adminMode ? ' on' : ''}`}
                                    aria-pressed={adminMode}
                                    onClick={() => setAdminMode(!adminMode)}
                                    aria-label={t('world.adminMode')}
                                    title={t(adminMode ? 'world.adminModeHint' : 'world.adminEnable')}
                                >
                                    <i className="pi pi-shield" aria-hidden="true" /> <span className="world-tool-label">{t('world.adminMode')}</span>
                                </button>
                                <button type="button" className="btn" onClick={() => setAdminOpen((v) => !v)} aria-expanded={adminOpen} title={t('world.admin.title')}>
                                    <i className="pi pi-ban" aria-hidden="true" /> <span className="world-tool-label">{t('world.admin.open')}</span>
                                </button>
                            </>
                        )}
                    </div>
                    <div className="world-tools" data-world-invite-anchor="">
                        {homeInviteEligible && (
                            <WorldWelcome signedIn={!!state?.signedIn} onDismiss={dismissInvite} onChoose={() => {
                                dismissInvite();
                                setIdeasTab('home');
                                setIdeasOpen(true);
                            }} />
                        )}
                    {undo && (
                        <div className="world-undo" role="status">
                            <button type="button" className="btn" onClick={() => void takeBack()} title="Ctrl+Z">
                                <i className="pi pi-undo" aria-hidden="true" />{' '}
                                {undo.kind === 'destroy'
                                    ? t(undo.count > 1 ? 'world.undoDestroyMany' : 'world.undoDestroy', { seconds: undo.left, count: undo.count })
                                    : undo.count > 1
                                      ? t('world.undoMany', { seconds: undo.left, count: undo.count })
                                      : t('world.undo', { seconds: undo.left })}
                            </button>
                        </div>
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
                            <button type="button" className="btn" onClick={() => setRot((v) => (v + 1) % 4)} title={t('world.rotateHint')}>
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
                        <div className="world-help" role="note" ref={helpBox}>
                            <ul>
                                {(touch ? HELP_TOUCH : HELP_MOUSE).map(([k, icon]) => (
                                    <li key={k}>
                                        <i className={`pi ${icon}`} aria-hidden="true" />
                                        <span>{t(`world.helpText.${k}`)}</span>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}
                    {warnDestroy && (
                        <div className="world-warn" role="alertdialog" aria-label={t('world.destroyWarnTitle')}>
                            <strong>{t('world.destroyWarnTitle')}</strong>
                            <p>{t('world.destroyWarnText', { limit: state?.foreignDestroyLimit ?? 5, solid: state?.solidDestroyLimit ?? 1 })}</p>
                            <div>
                                <button
                                    type="button"
                                    className="btn btn-danger"
                                    onClick={() => {
                                        store.set(DESTROY_KEY, true);
                                        setWarnDestroy(false);
                                    }}
                                >
                                    {t('world.gotIt')}
                                </button>
                                <button
                                    type="button"
                                    className="btn"
                                    onClick={() => {
                                        setWarnDestroy(false);
                                        setMode('build');
                                    }}
                                >
                                    {t('common.cancel')}
                                </button>
                            </div>
                        </div>
                    )}
                    {adminOpen && state?.admin && <WorldAdmin place={adminPlace} onChanged={() => void syncRef.current?.poll().catch(() => {})} onClose={() => { setAdminOpen(false); setAdminPlace(null); }} />}
                    {reportOpen && <WorldReport collect={collectReport} onClose={() => setReportOpen(false)} />}
                    {ideasOpen && engineRef.current && <WorldIdeas goal={projectGoal} featured={featured}
                        communityCard={(tab) => (community.known && tab !== 'home' && (!community.known.optedOut || tab === 'complex') ? <CommunityCard community={community} onShow={showCommunity} /> : null)}
                        projects={(projects.items.length > 0 || unfinishedHome) && (
                            <div className="world-projects">
                                <strong>{t('world.guide.projects')} {projects.items.length + Number(unfinishedHome)}/2</strong>
                                {unfinishedHome && <button type="button" className="btn" onClick={() => resumeProject(null)}>
                                    <i className="pi pi-home" aria-hidden="true" /> {t('world.myHome.button')}
                                </button>}
                                {projects.items.map((g, i) => {
                                    const name = t(`world.ideas.items.${g.id}.name`);
                                    return <span key={i} className="world-project">
                                        <button type="button" className="btn" onClick={() => resumeProject(i)} title={t('world.guide.show')}>
                                            <i className="pi pi-compass" aria-hidden="true" /> {name} ({g.anchor.x}, {g.anchor.z})
                                        </button>
                                        <button type="button" className="btn" onClick={() => removeProject(i)} aria-label={t('world.guide.stop') + ' ' + name} title={t('world.guide.stop')}>
                                            <i className="pi pi-times" aria-hidden="true" />
                                        </button>
                                    </span>;
                                })}
                            </div>
                        )}
                        cancelChoice={cancelButton}
                        homeCard={
                            home && hasHome && home.plot ? (
                                <div className="world-home-card" role="region" aria-label={t('world.myHome.title')}>
                                    <strong>{t('world.myHome.title')}</strong>
                                    <div className="world-home-card-preview">
                                        <CompletedHomePicture home={home} engine={engineRef.current} />
                                    </div>
                                    <p className="muted">{t(`world.myHome.status.${home.status}`)}</p>
                                    <div className="world-try-actions">
                                        <button type="button" className="btn btn-primary" onClick={() => { goToPlot(home.plot!); setIdeasOpen(false); }}>
                                            <i className="pi pi-home" aria-hidden="true" /> {t('world.myHome.go')}
                                        </button>
                                        {home.status !== 'completed' && (
                                            <button type="button" className="btn" onClick={() => { resumeProject(null); }}>
                                                {t('world.myHome.continue')}
                                            </button>
                                        )}
                                        <button type="button" className="btn" onClick={() => { setHomePanel(true); setIdeasOpen(false); }}>
                                            {t('world.myHome.settings')}
                                        </button>
                                    </div>
                                </div>
                            ) : undefined
                        }
                        key={ideasTab} engine={engineRef.current} initialTab={ideasTab} recipe={draft} onRecipe={setDraft} onTry={(target) => startTry(target)} onClose={() => setIdeasOpen(false)} />}
                    {/* TG_013 stage 8: never on a shared link's visit (the next ordinary visit offers it) */}
                    {!directLink.current && (
                        <WorldRecap
                            onVisible={setRecapVisible}
                            engine={() => engineRef.current}
                            ready={Boolean(state && !loading && !failed)}
                            revision={() => syncRef.current?.since ?? state?.revision ?? 0}
                            busy={!!notice?.idea || homeInviteEligible || firstBlock || ideasOpen || warnDestroy || Boolean(tryTarget) || Boolean(typeId) || mode === 'destroy' || homePanel || plaqueKey !== null}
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
                        <div className="world-warn world-first" role="alertdialog" aria-label={t('world.firstBlock.title')}>
                            <strong>{t('world.firstBlock.title')}</strong>
                            <p>{t('world.firstBlock.points')}</p>
                            <p>{t('world.firstBlock.respect')}</p>
                            <div>
                                <button type="button" className="btn btn-primary" onClick={() => setFirstBlock(false)}>
                                    {t('world.gotIt')}
                                </button>
                            </div>
                        </div>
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
                                setSearch('');
                                setTaskGroup(null);
                                setYardGroup(null);
                                setCategory('rare');
                                setPaletteOpen(true);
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
                    {signId !== null && <WorldSignPanel id={signId} onSaved={(id, text) => signLoader.current?.set(id, text)} onClose={() => setSignId(null)} />}
                    {plaqueKey && <WorldPlaquePanel homeKey={plaqueKey} onGo={(p) => goToPlot(p.plot)} onCopy={copyHomeLink} onClose={() => setPlaqueKey(null)} />}
                    {!ideasOpen && !tryTarget && <WorldCommunityPanel community={community} engine={engineRef.current} onPick={pickCommunity} onMaterial={searchFor} />}
                    {guideActive && guidePlan && guideSeen && (
                        <WorldGuidePanel
                            plan={guidePlan}
                            basePlan={guideBasePlan ?? undefined}
                            view={guideSeen}
                            next={guideNext ?? guideSeen.next}
                            turn={guideChoice.at}
                            onAnother={guideChoice.another}
                            mode={guideSettings.mode}
                            collapsed={guideSettings.collapsed}
                            home={!ordinaryGuide}
                            balance={balanceNow}
                            palette={ordinaryGuide?.palette ?? {}}
                            milestone={milestone}
                            name={(id) => t(`worldBlocks.${id}`)}
                            onMode={(mode) => setGuideSettings({ mode })}
                            onLayer={(layer) => setGuideSettings({ layer })}
                            onCollapse={() => setGuideSettings({ collapsed: !guideSettings.collapsed })}
                            onClose={() => {
                                if (ordinaryGuide) saveProjects({ ...projects, active: null });
                                setHomeGuide({ ...homeGuide, hidden: true });
                            }}
                            onShow={showNext}
                            onShowWrong={showWrong}
                            onPalette={ordinaryGuide ? (from, to) => {
                                // keyed by the idea's own material; choosing it again clears the swap
                                const palette = { ...ordinaryGuide.palette };
                                if (to === from) delete palette[from];
                                else palette[from] = to;
                                setGuide({ ...ordinaryGuide, palette });
                            } : undefined}
                            onPractise={practiseFromGuide}
                            onDismissMilestone={() => setMilestone(false)}
                            onMaterial={searchFor}
                            extra={
                                plantOpen ? (
                                    <WorldPlantPicker
                                        pending={home?.status === 'pending' && !state?.admin}
                                        species={plantSpecies}
                                        cell={plantCell}
                                        spots={plantSpots}
                                        busy={planting}
                                        onSpecies={setPlantSpecies}
                                        onCell={setPlantCell}
                                        onPlant={() => void plantHere()}
                                    />
                                ) : !ordinaryGuide ? cancelButton : undefined
                            }
                        />
                    )}
                    </div>
                    {tryTarget && tryPlan && (
                        <WorldTryPanel
                            plan={tryPlan}
                            report={tryReport}
                            balance={balanceNow}
                            signedIn={Boolean(state?.signedIn)}
                            name={(id) => t(`worldBlocks.${id}`)}
                            onRotate={rotateTry}
                            pinned={pinned}
                            onCancel={returnToIdeas}
                            onNudge={nudgeTry}
                            onSignIn={signInFromTry}
                            onStart={tryTarget.kind === 'home' && (home?.expired || (home?.status !== 'building' && home?.status !== 'completed')) ? startHere : undefined}
                            starting={starting}
                            full={tryTarget.kind === 'home' ? projects.items.length >= 2 : full}
                            onGuide={state?.signedIn && tryTarget.kind === 'idea' ? guideFromTry : undefined}
                        />
                    )}
                    {notice && (
                        <div data-testid={notice.idea ? 'world-ideas-notice' : undefined} className={`world-notice ${notice.tone}`} role="status" aria-live="polite">
                            <span>{t(notice.key, notice.values ?? {})}</span>
                            {notice.idea && (
                                <button type="button" className="btn btn-primary" onClick={() => {
                                    const project = IDEAS.find(i => i.id === notice.idea);
                                    if (project) {
                                        setFeatured(project.id);
                                        setIdeasTab(project.effort);
                                        setIdeasOpen(true);
                                    }
                                    show(null);
                                }}>{t('world.goal.open')}</button>
                            )}
                            {notice.practice && (
                                <button type="button" className="btn btn-primary" onClick={() => onNavigate('/')}>
                                    {t('world.practice')}
                                </button>
                            )}
                            {notice.login && (
                                <button type="button" className="btn btn-primary" onClick={() => onNavigate('/login')}>
                                    {t('common.logIn')}
                                </button>
                            )}
                            <button type="button" className="world-notice-close" onClick={() => show(null)} aria-label={t('world.close')}>
                                &times;
                            </button>
                        </div>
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
