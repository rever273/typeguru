import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { fetchWorldState } from "../api";
import { currentLocale } from "../i18n";

/** an account reaching this level has points enough to build something: it is invited to TypeWorld once */
export const WORLD_INVITE_LEVEL = 3;
const SEEN_KEY = "tg_world_invite_seen";
export const worldInviteSeen = (): boolean => { try { return localStorage.getItem(SEEN_KEY) === "1"; } catch { return true; } };
const markSeen = (): void => { try { localStorage.setItem(SEEN_KEY, "1"); } catch { /* unavailable */ } };

/** the points the account can spend in the world now; null when the world does not answer (then no invitation this time) */
export async function worldPoints(): Promise<number | null> {
  try {
    return (await fetchWorldState()).wallet.balance;
  } catch {
    return null;
  }
}

/** the one-time invitation in the middle of the screen; shown means seen, whatever the answer */
export function WorldInvite({ points, onOpen, onClose }: { points: number; onOpen: () => void; onClose: () => void }) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    markSeen();
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog ref={dialog} className="card training-dialog world-invite" aria-labelledby="world-invite-title" onCancel={(e) => { e.preventDefault(); onClose(); }} data-testid="world-invite">
      <button type="button" className="keys-report-x" onClick={onClose} aria-label={t("report.close")}>
        <i className="pi pi-times" aria-hidden="true" />
      </button>
      <div className="world-invite-hero" aria-hidden="true">
        <span className="world-invite-side">🌋</span>
        <span className="world-invite-main">🏰</span>
        <span className="world-invite-side">🛸</span>
        <span className="world-invite-ground" />
      </div>
      <div className="world-invite-body">
        <div className="world-invite-coins">
          <i className="pi pi-star-fill" aria-hidden="true" /> {points.toLocaleString(currentLocale())}
        </div>
        <h3 id="world-invite-title">{t("worldInvite.title", { points: points.toLocaleString(currentLocale()) })}</h3>
        <p className="world-invite-text">{t("worldInvite.text")}</p>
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
    </dialog>
  );
}
