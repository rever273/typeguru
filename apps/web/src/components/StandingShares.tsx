import { useEffect, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import type { TypingLanguage } from "@typeguru/contracts";
import { fetchStanding, type Standing } from "../api";

const SHARES = [
  { id: "speed", icon: "pi-bolt" },
  { id: "accuracy", icon: "pi-bullseye" },
  { id: "time", icon: "pi-clock" },
] as const;

/** "Faster / more accurate / more hard-working than N% of people" on a layout; nothing until there is something to be ahead in */
export function StandingShares({ lang }: { lang: TypingLanguage }) {
  const { t } = useTranslation();
  const [percent, setPercent] = useState<Standing["percent"]>(null);
  useEffect(() => {
    let off = false;
    setPercent(null);
    fetchStanding(lang).then((r) => { if (!off) setPercent(r?.percent ?? null); }).catch(() => undefined);
    return () => { off = true; };
  }, [lang]);
  const shown = SHARES.filter((s) => (percent?.[s.id] ?? 0) > 0);
  if (!percent || shown.length === 0) return null;
  return (
    <div className="standing-shares" data-testid="standing-shares">
      {shown.map((s) => (
        <div key={s.id} className={`standing-share standing-${s.id}`} title={t(`stats.standing.${s.id}Tip`)}>
          <i className={`pi ${s.icon}`} aria-hidden="true" />
          <span><Trans i18nKey={`stats.standing.${s.id}`} values={{ value: percent[s.id] }} components={{ b: <strong /> }} /></span>
        </div>
      ))}
    </div>
  );
}
