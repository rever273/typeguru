/**
 * When to invite a typist to TypeWorld (D166). A typist who has not built yet hears about it at 300, 1 000 and 5 000 points; one who
 * has spent points already knows the world and is reminded once more, when 5 000 points have gathered again. Never more than three
 * invitations a person, counted in this browser (localStorage): a second device may repeat them, which is fine for a hint.
 *
 * The points are the server's wallet; it is read only when the characters typed since the last look could have reached the next mark
 * (a typed character earns at most one point), so most lessons cost no request at all.
 */
import type { WorldWallet } from "@typeguru/contracts";

/** D265: the first mark is about the second lesson: early enough to connect the points with the building, and enough for some blocks */
const INVITE_MARKS = [300, 1000, 5000] as const;
const AFTER_BUILD_MARK = 5000;
const MOST_INVITES = 3;

export interface InviteState {
  /** invitations shown so far */
  shown: number;
  /** the one reminder after building has been shown: nothing more, ever */
  done: boolean;
  /** the total of typed characters from which the wallet is worth reading again */
  check: number;
}

const KEY = "tg_world_invites";
/** the old one-time invitation (level 3) counts as the first one */
const LEGACY_KEY = "tg_world_invite_seen";

export function readInviteState(): InviteState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const v = JSON.parse(raw) as Partial<InviteState>;
      return { shown: Number(v.shown) || 0, done: v.done === true, check: Number(v.check) || 0 };
    }
    return { shown: localStorage.getItem(LEGACY_KEY) === "1" ? 1 : 0, done: false, check: 0 };
  } catch {
    // no storage: never invite, rather than invite after every lesson
    return { shown: MOST_INVITES, done: true, check: 0 };
  }
}

export function saveInviteState(s: InviteState): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* unavailable */
  }
}

/** whether this lesson's character total is worth a look at the wallet */
export const inviteDue = (s: InviteState, charsTotal: number): boolean => !s.done && s.shown < MOST_INVITES && charsTotal >= s.check;

/**
 * The decision once the wallet is read: an invitation (and the state after it), or none and the character total to look again at.
 * `first` is the first invitation this person sees: it gets the dialog, later ones a toast.
 */
export function decideInvite(s: InviteState, wallet: Pick<WorldWallet, "balance" | "buildSpent">, charsTotal: number): { state: InviteState; invite: { points: number; first: boolean } | null } {
  const built = wallet.buildSpent > 0;
  const mark = built ? AFTER_BUILD_MARK : INVITE_MARKS[s.shown];
  if (mark === undefined) return { state: { ...s, done: true }, invite: null };
  if (wallet.balance < mark) return { state: { ...s, check: charsTotal + (mark - wallet.balance) }, invite: null };
  // a jump past several marks counts them all: a typist who reached 5 000 at once is not invited twice more
  const shown = built ? s.shown + 1 : Math.max(s.shown + 1, INVITE_MARKS.filter((m) => wallet.balance >= m).length);
  const done = built || shown >= MOST_INVITES;
  const next = done ? 0 : charsTotal + (INVITE_MARKS[shown]! - wallet.balance);
  return { state: { shown, done, check: next }, invite: { points: wallet.balance, first: s.shown === 0 } };
}

// Display quote for the static preview. Tests compare this with the full plan, including land.
export const OFFER_HOME = 'cottage';
export const OFFER_COST = 1519;
const VISITED = 'tg_world_visited';
const OFFER_SHOWN = 'tg_world_home_toast';
export function markWorldVisited() {
  try { localStorage.setItem(VISITED, '1'); } catch { /* optional */ }
}
export function markHomeToast() {
  try { localStorage.setItem(OFFER_SHOWN, '1'); } catch { /* optional */ }
}
export function canOfferHome(wallet: Pick<WorldWallet,'balance'|'buildSpent'|'built'>) {
  if (wallet.balance < OFFER_COST || wallet.buildSpent || wallet.built) return false;
  try {
    return !localStorage.getItem(VISITED) && !localStorage.getItem(OFFER_SHOWN)
      && !localStorage.getItem('tg_world_home_invite') && !localStorage.getItem('tg_world_welcome_seen');
  } catch { return false; }
}
