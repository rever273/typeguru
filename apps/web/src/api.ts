import { rememberKeys } from "./offline/lastKeys";
import type { ChatSurveyQuestion, ChatSurveySummary } from "@typeguru/contracts";
import { arrivalSettled, sendFirstArrival } from "./arrival";
import type { RecommendationAction, SocialProvider } from "@typeguru/contracts";
import type { BuildersResponse, CommunityLand, CommunityStatus, GameBannerSwitch, WorldActionResult, WorldBlockInfo, WorldBuildRequest, WorldChanges, WorldHomePlots, WorldHomePlant, WorldHomePlaque, WorldTower, WorldRecap, WorldLastBuild, WorldHomeSettings, WorldHomeStart, WorldHomeState, WorldChunks, WorldDestroyRequest, WorldTile, WorldTileIndex, WorldState, WorldUndoRequest, WorldLeaveRequest, WorldAdminRemover, WorldAdminUser, WorldLost, WorldPlaceRestoreRequest, WorldRestoreResult, WorldClearBlocksResult, CommunityIdeaState, WorldPerfReport, WorldPerfReportRow, ChatHistory, AuthConfig, Me, SettingsView, Stats, StatsDays, TypingKeysCompleteRequest, TypingKeysResult, TypingKeysStartResponse, TypingSettings, PracticeBoard, Standing, TestBoard, TopProfile, TypingLanguage, TypingTestResult, TypingTestCompleteRequest, TypingTestStartResponse } from "@typeguru/contracts";

/** The API client: same-origin JSON calls; the guest cookie is sent by the browser and never touched here. */

export class ApiRequestError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
    /** what the server added to the refusal (e.g. the balance or the time a limit ends) */
    readonly details: unknown = null,
  ) {
    super(message);
    this.name = "ApiRequestError";
  }
}

const REQUEST_TIMEOUT_MS = 20_000;
/** the body of an answer has its own, longer limit: a large one on a slow network still arrives */
const BODY_TIMEOUT_MS = 60_000;

/** keepalive: the request outlives a closing page (small bodies only) */
async function send<T>(method: string, path: string, body?: unknown, extraHeaders: Record<string, string> = {}, keepalive = false): Promise<T> {
  let res: Response;
  // a call that never answers is a failure like any other (status 0): the unsaved-results queue retries it
  const timeout = new AbortController();
  let timer = setTimeout(() => timeout.abort(), REQUEST_TIMEOUT_MS);
  try {
    res = await fetch(path, { method, keepalive, signal: timeout.signal, headers: { Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...extraHeaders }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiRequestError("NETWORK", "Could not reach the server. Check your connection and try again.", 0);
  } finally {
    clearTimeout(timer);
  }
  // our routes answer { error: { code, message } }; the sign-in library answers { code, message }
  type Refusal = { error?: { code?: string; message?: string; details?: unknown }; code?: string; message?: string } | null;
  let json: Refusal = null;
  let unreadable = false;
  timer = setTimeout(() => timeout.abort(), BODY_TIMEOUT_MS);
  try {
    json = (await res.json()) as Refusal;
  } catch {
    unreadable = true;
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw new ApiRequestError(json?.error?.code ?? json?.code ?? `HTTP_${res.status}`, json?.error?.message ?? json?.message ?? `The server answered ${res.status}.`, res.status, json?.error?.details ?? null);
  // a cut or unfinished body of a good answer is a lost connection, not an empty result: what was sent is tried again
  if (unreadable) throw new ApiRequestError("NETWORK", "Could not reach the server. Check your connection and try again.", 0);
  return json as T;
}

const CHAT_SURVEY = "/api/v1/chat/survey";
export const openChatSurvey = () => send<{ question: ChatSurveyQuestion | null }>("POST", CHAT_SURVEY, { action: "open" });
export const respondToChatSurvey = (question: ChatSurveyQuestion, score: number | null) =>
  send("POST", CHAT_SURVEY, { action: "respond", question, score });
export const commentOnChatSurvey = (question: ChatSurveyQuestion, comment: string) =>
  send("POST", CHAT_SURVEY, { action: "comment", question, comment });
export const chatSurveySummary = () => send<ChatSurveySummary>("GET", `${CHAT_SURVEY}/summary`);

export const browserTimeZone = (): string => {
  try {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    new Intl.DateTimeFormat("en", { timeZone }); // throws for a name the engine itself refuses (an unknown system zone gives "Etc/Unknown")
    return timeZone;
  } catch {
    return "UTC";
  }
};

let meListener: ((me: Me) => void) | null = null;
/** the unsaved-results queue binds itself to the identity of every `/me` answer */
export const onMe = (listener: (me: Me) => void): void => {
  meListener = listener;
};
let askingMe: Promise<Me> | null = null;
/** how many times somebody else has come: an answer asked for before that tells about the person who left */
let identity = 0;
/** compared before and after a wait: did somebody else come meanwhile */
export const personCount = (): number => identity;
/**
 * The header and the page ask at the same moment (on load, after a sign-in or a lesson): those calls share one request. It is shared only
 * until the browser's next task, so whoever asks after something has changed always gets a new answer.
 */
export const fetchMe = (): Promise<Me> => {
  if (askingMe) return askingMe;
  setTimeout(() => (askingMe = null), 0);
  const asked = identity;
  return (askingMe = send<Me>("GET", "/api/v1/me").then((me) => {
    if (asked === identity) {
      // an account was here and is not: another tab has logged it out
      if (me.guest && !me.ownerTag && accountHere) forgetSettings();
      else seeOwner(me.ownerTag);
      accountHere = !me.guest;
      meListener?.(me);
    }
    return me;
  }));
};
/**
 * The last settings answer, kept in memory so that a new lesson starts with them and not with the defaults. It belongs to `knownTag`, the
 * owner tag the latest `/me` answer or lesson plan gave (null: none yet): another tag is another person, and what was kept is dropped.
 */
let known: { values: TypingSettings; order: number } | null = null;
let knownTag: string | null = null;
let accountHere = false;
/** how many times the kept settings changed hands: an answer asked for before that is somebody else's */
let hands = 0;
let settingsOrder = 0;
const forgetSettings = (): void => {
  hands++;
  known = null;
  knownTag = null;
  accountHere = false;
};
/** a first tag is the same guest's: nothing is dropped */
const seeOwner = (tag: string | null | undefined): void => {
  if (!tag) return;
  if (knownTag && knownTag !== tag) forgetSettings();
  knownTag = tag;
};
/** `tag`: the owner of the lesson; a lesson without one (a test, offline) takes what is kept */
export const knownSettings = (tag?: string): TypingSettings | null => (known && (!tag || !knownTag || tag === knownTag) ? known.values : null);
/** keeps an answer, unless somebody else has come since it was asked for; a read asked for before a later save was answered is old */
const remembered = (request: () => Promise<SettingsView>, save = false): Promise<SettingsView> => {
  const mine = hands;
  const asked = ++settingsOrder;
  return request().then((view) => {
    const order = save ? ++settingsOrder : asked;
    if (mine === hands && !(known && order < known.order)) known = { values: view.values, order };
    return view;
  });
};
/** the settings changes on their way to the server, one after another; what reads the settings (a lesson, a test, the page itself) waits for them */
let settingsWrites: Promise<unknown> = Promise.resolve();
const settled = <T>(request: () => Promise<T>): Promise<T> => settingsWrites.then(request);
export const fetchSettings = () => settled(() => remembered(() => send<SettingsView>("GET", "/api/v1/settings")));
/** it may create a guest, so the arrival goes first */
export const saveSettings = (values: TypingSettings) => arrivalSettled().then(() => send<SettingsView>("PUT", "/api/v1/settings", values));
/** every settings change made so far has its answer */
export const settingsSaved = () => settled(() => Promise.resolve());
const readPracticeSettings = () => remembered(() => send<SettingsView>("GET", "/api/v1/settings/practice"));
export const fetchPracticeSettings = () => settled(readPracticeSettings);
/** keepalive: a change made just before the page closes still arrives */
export const savePracticeSettings = (revision: string | null, values: TypingSettings) => arrivalSettled().then(() => remembered(() => send<SettingsView>("PUT", "/api/v1/settings/practice", { revision, values }, {}, true), true));
/** the page is closing: no waiting for the change before this one (its answer would never come here), and no refusal for an old revision */
export const saveLastPracticeSettings = (values: TypingSettings) => remembered(() => send<SettingsView>("PUT", "/api/v1/settings/practice", { revision: null, values, last: true }, {}, true), true);
/**
 * Saves only the fields the person has just changed, after any earlier change. When the settings have a newer revision by then (the change
 * before this one, another tab), the same fields are put on top of it: the last thing a person set is what stays.
 */
export function changePracticeSettings(revision: string | null, values: TypingSettings): Promise<SettingsView> {
  const write = settled(() =>
    savePracticeSettings(revision, values).catch(async (e: unknown) => {
      if (!(e instanceof ApiRequestError) || e.status !== 409) throw e;
      return savePracticeSettings((await readPracticeSettings()).revision ?? null, values);
    }),
  );
  settingsWrites = write.catch(() => undefined);
  return write;
}
export const answerTrainingRecommendation = (action: RecommendationAction) => send<{ applied: boolean }>("POST", "/api/v1/settings/recommendation", action);

export const startTypingKeys = () =>
  settled(sendFirstArrival).then(() => {
    const asked = identity;
    return send<TypingKeysStartResponse>("POST", "/api/v1/keys/start", {}).then((plan) => {
      if (asked === identity) seeOwner(plan.ownerTag);
      return plan;
    });
  }).then((plan) => {
    rememberKeys(plan);
    return plan;
  });
/** the complete request exactly as it will be sent again from the queue (the time zone is in the body) */
export const sendComplete = (lessonId: string, body: TypingKeysCompleteRequest) => send<TypingKeysResult>("POST", `/api/v1/keys/${encodeURIComponent(lessonId)}/complete`, body);

// ---------- accounts ----------

export const fetchAuthConfig = () => send<AuthConfig>("GET", "/api/v1/auth/config");
/** asks for a sign-in code; the Turnstile token (when the page has the widget) goes in a header the server verifies */
export const sendSignInCode = (email: string, turnstileToken?: string) =>
  send<{ success: boolean }>("POST", "/api/auth/email-otp/send-verification-otp", { email, type: "sign-in" }, turnstileToken ? { "X-Turnstile-Token": turnstileToken } : {});
export const signInWithCode = (email: string, otp: string) => send<{ token: string }>("POST", "/api/auth/sign-in/email-otp", { email, otp });
/** the address the provider sends the browser to; the page then leaves for it (a failure comes back as /login?error=<code>) */
export const startSocialSignIn = (provider: SocialProvider) => send<{ url: string }>("POST", "/api/auth/sign-in/social", { provider, callbackURL: "/", errorCallbackURL: "/login" });
export const signOut = () => send<{ success: boolean }>("POST", "/api/auth/sign-out", {});
export const saveDisplayName = (name: string) => send<{ name: string }>("PUT", "/api/v1/profile", { name });
export const saveAvatar = (image: string | null) => send<{ hasAvatar: boolean }>("PUT", "/api/v1/profile/avatar", { image });
export const removeAvatarOf = (seed: string) => send<{ removed: boolean }>("POST", "/api/v1/moderation/avatar/remove", { seed });
export const lookupAvatars = (seeds: string[]) => send<{ seeds: string[] }>("POST", "/api/v1/avatars/lookup", { seeds });
export const fetchAdminSeeds = () => send<{ seeds: string[] }>("GET", "/api/v1/admins");
/** one step of the deletion; repeat until done is true */
export const deleteAccountStep = () => send<{ done: boolean }>("POST", "/api/v1/account/delete", { confirm: "DELETE" });

/** the header and the pages listen for this after a sign-in, sign-out or rename; `other`: somebody else is here now, what is on the page is not theirs */
export const announceAuth = (other = true): void => {
  if (other) {
    identity++;
    askingMe = null;
    forgetSettings();
  }
  window.dispatchEvent(new CustomEvent("tg:auth", { detail: { other } }));
  window.dispatchEvent(new Event("tg:xp"));
};

export const startTest = () => settled(arrivalSettled).then(() => send<TypingTestStartResponse>("POST", "/api/v1/tests/start", {}));
export const sendTestComplete = (testId: string, body: TypingTestCompleteRequest) => send<TypingTestResult>("POST", `/api/v1/tests/${encodeURIComponent(testId)}/complete`, body);
export const fetchTopProfile = (seed: string, lang?: TypingLanguage) => send<TopProfile>("GET", `/api/v1/top/profile?seed=${encodeURIComponent(seed)}${lang ? `&lang=${lang}` : ""}`);
const query = (values: Record<string, string | undefined>): string => {
  const set = Object.entries(values).filter((e): e is [string, string] => e[1] !== undefined);
  return set.length ? `?${new URLSearchParams(set).toString()}` : "";
};
export const fetchPracticeBoard = (hideGuests: boolean, lang?: TypingLanguage) => send<PracticeBoard>("GET", `/api/v1/top/practice${query({ hideGuests: hideGuests ? "1" : undefined, lang })}`);
export const fetchTestBoard = (lang?: TypingLanguage) => send<TestBoard>("GET", `/api/v1/top/test${query({ lang })}`);
export const fetchBuilders = () => send<BuildersResponse>("GET", "/api/v1/top/builders");
export const saveShowCountry = (showCountry: boolean) => send<{ showCountry: boolean }>("PUT", "/api/v1/profile/privacy", { showCountry });

export const fetchChatHistory = (before?: number) => send<ChatHistory>("GET", `/api/v1/chat/history${before ? `?before=${before}` : ""}`);

/** how many people the caller is ahead of on a layout, and their shares; null = nothing to compare */
export const fetchStanding = (lang: TypingLanguage) => send<Standing | null>("GET", `/api/v1/top/standing?lang=${lang}`);
export const fetchStats = (days: StatsDays, lang?: TypingLanguage) => send<Stats>("GET", `/api/v1/stats?days=${days}&timezone=${encodeURIComponent(browserTimeZone())}${lang ? `&lang=${lang}` : ""}`);

/** the header listens for this to reload the XP after a lesson */
export const announceXp = (): void => {
  window.dispatchEvent(new Event("tg:xp"));
};

export type { BuilderRow, BuildersResponse, AuthConfig, Me, SettingsView, Stats, StatsDays, TypingKeysResult, TypingKeysStartResponse, TypingKeyState, TypingKeyToken, TypingSettings, KeysOverview, TypingKeyboardAnalytics, PracticeBoard, PracticeRow, Standing, TestBoard, TestRow, TopProfile, TypingTestResult, TypingTestStartResponse } from "@typeguru/contracts";

// ---------- TypeWorld (D126) ----------

export const worldBuildCelebration = (body: import('@typeguru/contracts').WorldBuildCelebrationInput) =>
    send<{ event: import('@typeguru/contracts').WorldBuildCelebration | null }>("POST", "/api/v1/world/build-celebration", body);
export type WorldCrowd = { online: number; costumes?: number[]; /** the look code of this page's own walker */ you?: number; events?: Partial<Record<import("@typeguru/contracts").WorldLessonFirework | "letter", number>>; firework?: import("@typeguru/contracts").WorldLessonFireworkEvent; builds?: import("@typeguru/contracts").WorldBuildCelebration[] };
export const worldPresence = (viewer: string) => send<WorldCrowd>("POST", "/api/v1/world/presence?crowd=1", { viewer });
/** D168: the shared monument being built now and this person's share */
export const fetchCommunity = () => send<CommunityStatus>("GET", "/api/v1/community");
export const fetchCommunityLand = () => send<CommunityLand>("GET", "/api/v1/community/land", undefined, { "Cache-Control": "no-cache" });
export const fetchWorldState = (coast = false) => send<WorldState>("GET", `/api/v1/world/state${coast ? "?coast=1" : ""}`);
export const fetchWorldChunks = (keys: ReadonlyArray<readonly [number, number]>) => send<WorldChunks>("GET", `/api/v1/world/chunks?keys=${keys.map(([cx, cz]) => `${cx}:${cz}`).join(",")}`);
// the cacheable map (2026-12-07): the keys of tiles (never cached), then each tile under its key (kept by the browser and the edge)
export const fetchWorldTileIndex = (tiles: ReadonlyArray<readonly [number, number]>) => send<WorldTileIndex>("GET", `/api/v1/world/tiles?tiles=${tiles.map(([tx, tz]) => `${tx}:${tz}`).join(",")}`);
export const fetchWorldTile = (tx: number, tz: number, key: string) => send<WorldTile>("GET", `/api/v1/world/tile/${tx}/${tz}/${key}`);
/** a tile only from this browser's own cache (a tile never changes under its key); null when it is not kept, or the browser cannot say */
export const keptWorldTile = async (tx: number, tz: number, key: string): Promise<WorldTile | null> => {
  const res = await fetch(`/api/v1/world/tile/${tx}/${tz}/${key}`, { cache: "only-if-cached", mode: "same-origin", headers: { Accept: "application/json" } });
  return res.ok ? ((await res.json()) as WorldTile) : null;
};
export const fetchWorldChanges = (since: number) => send<WorldChanges>("GET", `/api/v1/world/changes?since=${since}`);
export const fetchWorldBlock = (id: number) => send<WorldBlockInfo>("GET", `/api/v1/world/block/${id}`);
// D196: name boards: the texts of boards in view, one board with what the session may do, and writing (an empty text erases)
export const fetchWorldSignTexts = (ids: readonly number[]) => send<import("@typeguru/contracts").WorldSignTexts>("GET", `/api/v1/world/signs?ids=${ids.join(",")}`);
export const fetchWorldSign = (id: number) => send<import("@typeguru/contracts").WorldSign>("GET", `/api/v1/world/sign/${id}`);
export const saveWorldSign = (id: number, text: string) => send<import("@typeguru/contracts").WorldSign>("POST", "/api/v1/world/sign", { id, text });
// TG_013 stage 4: the caller's own home, the protecting plots of some chunks (public rectangles), and the choice of a design and place
export const fetchWorldHome = () => send<WorldHomeState>("GET", "/api/v1/world/home");
export const fetchWorldHomes = (keys: ReadonlyArray<readonly [number, number]>) => send<WorldHomePlots>("GET", `/api/v1/world/homes?keys=${keys.map(([cx, cz]) => `${cx}:${cz}`).join(",")}`);
export const cancelWorldHome = (key: string) => send<WorldHomeState>("POST", "/api/v1/world/home/cancel", { key });
export const startWorldHome = (body: WorldHomeStart) => send<WorldHomeState>("POST", "/api/v1/world/home/start", body);
export const plantWorldTree = (body: WorldHomePlant) => send<WorldHomeState>("POST", "/api/v1/world/home/plant", body);
export const fetchHomePlaque = (key: string) => send<WorldHomePlaque>("GET", `/api/v1/world/home/${encodeURIComponent(key)}/plaque`);
/** TG_014: the caller's letter album and own letters around the home; picking one up */
export const fetchWorldLetters = () => send<import("@typeguru/contracts").WorldLetters>("GET", "/api/v1/world/letters");
export const collectWorldLetter = (id: number) => send<import("@typeguru/contracts").WorldLetterCollect>("POST", `/api/v1/world/letters/${id}/collect`);
/** guests: this page's own walker went into a finished home (the server counts one per visitor, home and UTC day) */
export const reportHomeVisit = (key: string, viewer: string) => send<import("@typeguru/contracts").WorldHomeVisitResult>("POST", `/api/v1/world/home/${encodeURIComponent(key)}/visit`, { viewer });
export const fetchWorldRecap = (since: number) => send<WorldRecap>("GET", `/api/v1/world/recap?since=${since}`);
export const fetchWorldTower = () => send<WorldTower>("GET", "/api/v1/world/tower");
export const saveWorldHomeSettings = (body: WorldHomeSettings) => send<WorldHomeState>("PUT", "/api/v1/world/home/settings", body);
// D144, D243: a change may be sent as the page closes
export const worldBuild = (body: WorldBuildRequest) => send<WorldActionResult>("POST", "/api/v1/world/build", body, {}, true);
export const worldDestroy = (body: WorldDestroyRequest) => send<WorldActionResult>("POST", "/api/v1/world/destroy", body, {}, true);
export const worldUndo = (body: WorldUndoRequest) => send<WorldActionResult>("POST", "/api/v1/world/undo", body, {}, true);
export const worldLeave = (body: WorldLeaveRequest) => send<{ accepted: number }>("POST", "/api/v1/world/leave", body, {}, true);
// D151: administrators only (anybody else gets the unknown-route 404)
export const worldAdminUsers = (q: string) => send<{ users: WorldAdminUser[] }>("GET", `/api/v1/world/admin/users?q=${encodeURIComponent(q)}`);
export const worldAdminBans = () => send<{ users: WorldAdminUser[] }>("GET", "/api/v1/world/admin/bans");
export const worldAdminBan = (userId: string, banned: boolean) => send<{ ok: true }>("POST", "/api/v1/world/admin/ban", { userId, banned });
// D209: the bulk removal of one person's blocks (count only, or one step of up to 500 blocks) and the community idea
export const worldAdminClearBlocks = (userId: string, count = false, after?: { y: number; id: number }) => send<WorldClearBlocksResult>("POST", "/api/v1/world/admin/clear-blocks", { userId, count, ...(after ? { after } : {}) });
/** D226: a person's own blocks that others removed; the history of a place, putting blocks back and allowing removals again (administrators) */
export const fetchWorldLost = () => send<WorldLost>("GET", "/api/v1/world/lost");
export const restoreWorldLost = (before?: number) => send<WorldRestoreResult>("POST", "/api/v1/world/lost/restore", before ? { before } : {});
export const worldAdminRemovals = (x: number, z: number) => send<{ people: WorldAdminRemover[] }>("GET", `/api/v1/world/admin/removals?x=${x}&z=${z}`);
export const worldAdminRestore = (body: WorldPlaceRestoreRequest) => send<WorldRestoreResult>("POST", "/api/v1/world/admin/restore", body);
export const worldAdminAllow = (userId: string) => send<{ ok: true }>("POST", "/api/v1/world/admin/allow", { userId });
export const fetchCommunityIdeas = () => send<{ ideas: CommunityIdeaState[]; finished: Array<{ id: string; x: number; z: number }> }>("GET", "/api/v1/world/community-ideas");
export const fetchCommunityCells = () => send<{ id: string | null; missing: number[] }>("GET", "/api/v1/world/community-ideas/cells");
export const communityOptOut = (id: string) => send<{ ok: true }>("POST", "/api/v1/world/community-ideas/optout", { id });
export const communityOptIn = (id: string) => send<{ ok: true }>("POST", "/api/v1/world/community-ideas/optin", { id });
/** D218: where the newest building of the world stands */
export const fetchWorldLastBuild = () => send<WorldLastBuild>("GET", "/api/v1/world/last-build");
/** D157: a lag report (sent only from the button) and the administrator's list of them */
export const sendWorldReport = (report: WorldPerfReport) => send<{ id: string }>("POST", "/api/v1/world/report", report);
export const worldAdminReports = () => send<{ reports: WorldPerfReportRow[] }>("GET", "/api/v1/world/admin/reports");

export type AdminActivityReport = { summary: { total: number; guests: number | null; guestsCompleted: number | null; users: number | null; activeNow: number | null; activeHour: number | null; active1: number | null; active7: number | null; active30: number | null; lastSeen: string | null }; daily: Array<{ day: string; people: number; lessons: number; activeMs: number }>; generatedAt: string; today: string };
export const fetchAdminActivity = () => send<AdminActivityReport>("GET", `/api/v1/admin/activity?tz=${encodeURIComponent(browserTimeZone())}`);
/** D276: the banner of the owner's game, switched for everybody by an administrator */
export const fetchGameBannerSwitch = () => send<{ admin: boolean; on: boolean }>("GET", "/api/v1/admin/game-banner");
export const turnGameBanner = (on: boolean) => send<GameBannerSwitch>("PUT", "/api/v1/admin/game-banner", { on } satisfies GameBannerSwitch);
export const fetchActivityAccess = () => send<{ admin: boolean }>("GET", "/api/v1/admin/activity-access");
