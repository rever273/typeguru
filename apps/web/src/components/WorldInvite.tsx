import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { fetchWorldState } from "../api";
import { currentLocale } from "../i18n";
import { cheer } from "./cheers";
import { useOutsideClose } from "./outside";
import { canOfferHome, OFFER_HOME, decideInvite, inviteDue, readInviteState, saveInviteState } from "./worldInvites";

/** the first invitation is a dialog, shown by the header (XpBadge) when this event comes */
export const WORLD_INVITE_EVENT = "tg:world-invite";
export interface WorldInviteDetail { points: number; guest: boolean }

/**
 * After a finished lesson: read the wallet only when an invitation may be due (D166), then invite with a dialog the first time and a
 * toast later. A world that does not answer means no invitation this time.
 */
export async function inviteAfterLesson(charsTotal: number | undefined, pending?: ReturnType<typeof fetchWorldState>): Promise<void> {
  if (charsTotal === undefined) return;
  const before = readInviteState();
  if (!inviteDue(before, charsTotal)) return;
  let wallet, guest;
  let interrupted = false;
  const interrupt = () => { interrupted = true; };
  const events = ["keydown", "beforeinput", "pointerdown", "visibilitychange", "tg:auth"];
  for (const event of events) window.addEventListener(event, interrupt, true);
  try {
    const state = await (pending ?? fetchWorldState());
    wallet = state.wallet;
    guest = !state.signedIn;
  } catch {
    return;
  } finally {
    for (const event of events) window.removeEventListener(event, interrupt, true);
  }
  const current = readInviteState();
  if (!inviteDue(current, charsTotal)) return;
  const { state, invite } = decideInvite(current, wallet, charsTotal);
  // D265: the dialog never covers another window or typing that has gone on; nothing is saved, so the next lesson asks again
  if (invite?.first && (interrupted || document.hidden || document.querySelector('dialog[open], [aria-modal="true"]'))) return;
  saveInviteState(state);
  if (!invite) return;
  if (!invite.first && !pending && canOfferHome(wallet)) {
    if (!interrupted && !document.hidden && document.querySelector('.practice-frame') &&
        !document.querySelector('dialog[open], [aria-modal="true"], .typing-focus, .world-goal-strip')) {
      cheer(homeCheer(guest));
    }
    return;
  }
  if (invite.first) window.dispatchEvent(new CustomEvent<WorldInviteDetail>(WORLD_INVITE_EVENT, { detail: { points: invite.points, guest } }));
  else cheer({ kind: "world", icon: "pi-globe", text: guest ? "worldInviteGuest" : "worldInvite", values: { points: invite.points }, to: "/world", ms: 12_000 });
}

export function homeCheer(guest: boolean, preview = false): import('./cheers').Cheer {
  return { kind: 'world', icon: 'pi-home', text: guest ? 'worldInviteGuest' : 'worldInvite',
    homeOffer: { guest, preview }, to: '/world?example=' + OFFER_HOME, ms: 14_000 };
}

/** the first invitation, in the middle of the screen */
export function WorldInvite({ points, guest, onOpen, onClose }: { points: number; guest: boolean; onOpen: () => void; onClose: () => void }) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const outside = useOutsideClose(onClose);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  // outside the header, which a phone turned sideways does not show
  return createPortal(
    <dialog ref={dialog} className="card training-dialog world-invite" aria-labelledby="world-invite-title" {...outside} onCancel={(e) => { e.preventDefault(); onClose(); }} data-testid="world-invite">
      <button type="button" className="keys-report-x" onClick={onClose} aria-label={t("report.close")}>
        <i className="pi pi-times" aria-hidden="true" />
      </button>
      <div className="world-invite-hero" aria-hidden="true">
        <span className="world-invite-side"><i className="pi pi-volcano" /></span>
        <span className="world-invite-main"><i className="pi pi-castle" /></span>
        <span className="world-invite-side"><i className="pi pi-planet" /></span>
        <span className="world-invite-ground" />
      </div>
      <div className="world-invite-body">
        <div className="world-invite-coins">
          <i className="pi pi-star-fill" aria-hidden="true" /> {points.toLocaleString(currentLocale())}
        </div>
        <h3 id="world-invite-title">{t("worldInvite.title", { points: points.toLocaleString(currentLocale()) })}</h3>
        <p className="world-invite-text">{t("worldInvite.text")}</p>
        {guest && <p className="world-invite-text">{t("worldInvite.guest")}</p>}
        <ul className="world-invite-points">
          <li><span className="world-invite-ico"><i className="pi pi-users" aria-hidden="true" /></span>{t("worldInvite.together")}</li>
          <li><span className="world-invite-ico"><i className="pi pi-bolt" aria-hidden="true" /></span>{t("worldInvite.quick")}</li>
          <li><span className="world-invite-ico"><i className="pi pi-chart-line" aria-hidden="true" /></span>{t("worldInvite.motivation")}</li>
        </ul>
        <div className="world-invite-actions">
          <button type="button" className="btn btn-primary world-invite-open" onClick={onOpen} autoFocus>
            <i className="pi pi-globe" aria-hidden="true" /> {t("worldInvite.open")}
          </button>
          <button type="button" className="btn world-invite-later" onClick={onClose}>
            {t("worldInvite.later")}
          </button>
        </div>
      </div>
    </dialog>,
    document.body,
  );
}
