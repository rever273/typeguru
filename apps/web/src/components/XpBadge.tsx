import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { fetchMe, type Me } from "../api";
import i18n from "../i18n";
import { cheer, levelCheer } from "./cheers";

// A new title for each of the first 200 levels. Titles are presentation only; XP remains server-owned.
// 10 stages × 20 names; the words are in the locales (xp.stages, xp.names)
const STAGES = 10;
const NAMES = 20;
const rankOf = (level: number) => {
  const index = Math.min(Math.max(level - 1, 0), STAGES * NAMES - 1);
  const palette = ["#df9d66", "#b0becb", "#efc55d", "#7dc9b1", "#76b8f0", "#a995ef", "#e689c7", "#eb8c87", "#edb65f", "#bca6ff"];
  const icons = ["pi-star", "pi-compass", "pi-bolt", "pi-heart", "pi-key", "pi-sparkles", "pi-sun", "pi-trophy", "pi-star-fill", "pi-crown"];
  const stage = Math.floor(index / NAMES);
  const name = i18n.t("xp.rank", { stage: i18n.t(`xp.stages.${stage}`), name: i18n.t(`xp.names.${index % NAMES}`) });
  return { name, color: palette[stage]!, icon: icons[stage]! };
};

const BURSTS = [
  { x: "12%", y: "20%", delay: 0, hue: 45 },
  { x: "58%", y: "-10%", delay: 0.35, hue: 200 },
  { x: "88%", y: "35%", delay: 0.7, hue: 320 },
  { x: "35%", y: "60%", delay: 1.0, hue: 130 },
];
const SPARKS = 12;

/** a few bursts of sparks over the badge for a new level; pure CSS, and nothing at all with reduced motion */
function Fireworks() {
  return (
    <span className="xp-fireworks" aria-hidden="true">
      {BURSTS.map((b, i) => (
        <span key={i} className="xp-burst" style={{ left: b.x, top: b.y }}>
          {Array.from({ length: SPARKS }, (_, k) => (
            <i key={k} style={{ "--a": `${(360 / SPARKS) * k}deg`, "--h": b.hue + (k % 3) * 25, animationDelay: `${b.delay}s` } as React.CSSProperties} />
          ))}
        </span>
      ))}
    </span>
  );
}

/**
 * The XP and level of the player in the header, from the server's ledger. A finished lesson shows a small "+XP" and the bar fills
 * smoothly; a new level makes the badge glow once, and every fifth level is also said in a toast.
 */
export function XpBadge() {
  const { t } = useTranslation();
  const [me, setMe] = useState<Me | null>(null);
  const prev = useRef<Me | null>(null);
  const [fx, setFx] = useState<{ gained: number; levelUp: boolean } | null>(null);

  useEffect(() => {
    let off = false;
    let clear: number | undefined;
    const load = () =>
      fetchMe()
        .then((r) => {
          if (off) return;
          const before = prev.current;
          if (before && r.xp.total > before.xp.total) {
            // not when logging in joined a guest's progress to an account: that level was not just earned
            const joined = before.guest !== r.guest;
            if (!joined) cheer(levelCheer(before.xp.level, r.xp.level, rankOf(r.xp.level).name));
            const levelUp = !joined && r.xp.level > before.xp.level;
            setFx({ gained: r.xp.total - before.xp.total, levelUp });
            window.clearTimeout(clear);
            clear = window.setTimeout(() => setFx(null), levelUp ? 2600 : 2200);
          }
          prev.current = r;
          setMe(r);
        })
        .catch(() => undefined);
    void load();
    window.addEventListener("tg:xp", load);
    return () => {
      off = true;
      window.clearTimeout(clear);
      window.removeEventListener("tg:xp", load);
    };
  }, []);

  if (!me) return null;
  const p = me.xp;
  const tier = rankOf(p.level);
  const pct = Math.round((p.withinLevel / p.threshold) * 100);
  const label = t("xp.label", { level: p.level, rank: tier.name, within: p.withinLevel, threshold: p.threshold, total: p.total });
  return (
    <div className="xp-tracks" aria-label={t("xp.yourLevel")}>
      <div className={`xp-track xp-typing${fx?.levelUp ? " xp-levelup" : ""}`} style={{ "--tier": tier.color } as React.CSSProperties} tabIndex={0} aria-label={label} data-testid="xp-typing">
        <span className="xp-badge" aria-hidden="true">
          <i className={`pi ${tier.icon}`} />
          <span className="xp-level">{p.level}</span>
        </span>
        <span className="xp-body" aria-hidden="true">
          <span className="xp-name">{tier.name} <span className="xp-lv">{t("xp.levelShort", { level: p.level })}</span></span>
          <span className="xp-bar"><span style={{ width: `${pct}%` }} /></span>
          <span className="xp-num">{p.withinLevel} / {p.threshold} XP</span>
        </span>
        {fx && fx.gained > 0 && <span className="xp-gain" key={p.total} aria-hidden="true">+{fx.gained} XP</span>}
        {fx?.levelUp && <Fireworks key={`fw${p.level}`} />}
        <span className="xp-tip" role="tooltip">
          <strong>{tier.name} · {t("xp.levelShort", { level: p.level })}</strong>
          <br />
          {t("xp.toNext", { within: p.withinLevel, threshold: p.threshold, next: p.level + 1, total: p.total })}
          <br />
          <span className="muted">{t("xp.rule")}</span>
        </span>
      </div>
    </div>
  );
}
