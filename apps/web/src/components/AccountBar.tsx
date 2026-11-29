import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import * as api from "../api";
import type { Me } from "../api";
import { Avatar } from "./Avatar";

/** The account corner of the header: "Log in" for a guest, the name and "Log out" for a signed-in account. */
export function AccountBar({ onNavigate }: { onNavigate: (path: string) => void }) {
  const [me, setMe] = useState<Me | null>(null);
  const [busy, setBusy] = useState(false);
  const { t } = useTranslation();

  useEffect(() => {
    let off = false;
    const load = () => api.fetchMe().then((r) => { if (!off) setMe(r); }).catch(() => undefined);
    void load();
    window.addEventListener("tg:auth", load);
    return () => {
      off = true;
      window.removeEventListener("tg:auth", load);
    };
  }, []);

  if (!me) return null;
  const go = (path: string) => (e: React.MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    onNavigate(path);
  };
  if (!me.user) {
    return (
      <div className="account-bar">
        <a className="btn btn-primary" href="/login" onClick={go("/login")} data-testid="log-in"><i className="pi pi-sign-in" aria-hidden="true" /> {t("common.logIn")}</a>
      </div>
    );
  }
  const logOut = () => {
    setBusy(true);
    api.signOut()
      .catch(() => undefined)
      .finally(() => {
        setBusy(false);
        api.announceAuth();
        onNavigate("/");
      });
  };
  return (
    <div className="account-bar ym-hide-content">
      <a className="account-name" href="/settings" onClick={go("/settings")} title={t("account.settingsTitle")} data-testid="account-name">
        {me.user.avatarSeed ? <Avatar seed={me.user.avatarSeed} size={24} hasAvatar={me.user.hasAvatar} /> : <i className="pi pi-user" aria-hidden="true" />} {me.user.name}
      </a>
      <button type="button" className="btn" onClick={logOut} disabled={busy} data-testid="log-out"><i className="pi pi-sign-out" aria-hidden="true" /> {t("common.logOut")}</button>
    </div>
  );
}
