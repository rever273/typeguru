import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { CommunityStatus } from "@typeguru/contracts";
import { fetchCommunity } from "../api";

/** the person closed the strip: it never shows again in this browser (D168) */
const HIDE_KEY = "tg_community_hidden";
const hiddenNow = (): boolean => {
  try {
    return localStorage.getItem(HIDE_KEY) === "1";
  } catch {
    return false;
  }
};

/** a share of the monument in percent; one lesson is a few thousandths of one, so a person's share shows three decimals */
const pct = (part: number, total: number, digits = 2): string => ((Math.min(part, total) / Math.max(1, total)) * 100).toFixed(digits);

/**
 * D168: a quiet strip on the practice page while a shared monument is being built: how far it is, this person's share, a way to look at
 * it in the world, and a close button that hides it for good. Nothing at all when no monument is being built or after it was closed.
 */
export function CommunityStrip({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { t } = useTranslation();
  const [hidden, setHidden] = useState(hiddenNow);
  const [now, setNow] = useState<CommunityStatus["active"]>(null);
  useEffect(() => {
    if (hidden) return;
    let off = false;
    // read on opening and after every finished lesson (its blocks come with the next minute's run)
    const read = () => void fetchCommunity().then((r) => !off && setNow(r.active)).catch(() => {});
    read();
    window.addEventListener("tg:xp", read);
    return () => {
      off = true;
      window.removeEventListener("tg:xp", read);
    };
  }, [hidden]);
  if (hidden || !now) return null;
  const hide = () => {
    try {
      localStorage.setItem(HIDE_KEY, "1");
    } catch {
      /* unavailable: hidden for this visit */
    }
    setHidden(true);
  };
  return (
    <div className="community-strip" data-testid="community-strip">
      <i className="pi pi-building" aria-hidden="true" />
      <span className="community-strip-text">
        {t("community.strip", { percent: pct(now.placed, now.total) })}
        <span className="community-strip-share">{t("community.share", { share: pct(now.mine, now.total, 3) })}</span>
      </span>
      <button type="button" className="btn btn-sm community-strip-look" onClick={() => onNavigate(now.last ? `/world?x=${now.last[0]}&z=${now.last[2]}&y=${now.last[1]}` : `/world?x=${now.centre[0]}&z=${now.centre[1]}`)}>
        <i className="pi pi-eye" aria-hidden="true" /> {t("community.look")}
      </button>
      <button type="button" className="community-strip-hide" onClick={hide} aria-label={t("community.hide")} title={t("community.hide")}>
        <i className="pi pi-times" aria-hidden="true" />
      </button>
    </div>
  );
}
