import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { fetchMe, type Me } from "../api";
import i18n from "../i18n";
import { cheer, levelCheer } from "./cheers";
import { LoadingRing } from "./PracticeLoading";
import { WORLD_INVITE_LEVEL, WorldInvite, worldInviteSeen, worldPoints } from "./WorldInvite";

// A new title for each of the first 200 levels. Titles are presentation only; XP remains server-owned.
// 10 stages × 20 names; the words are in the locales (xp.stages, xp.names)
const STAGES = 10;
const NAMES = 20;
const PALETTE = ["#df9d66", "#b0becb", "#efc55d", "#7dc9b1", "#76b8f0", "#a995ef", "#e689c7", "#eb8c87", "#edb65f", "#bca6ff"] as const;
const rankIndex = (level: number) => Math.min(Math.max(level - 1, 0), STAGES * NAMES - 1);
const stageOf = (index: number) => Math.floor(index / NAMES);

const rankOf = (level: number) => {
  const index = rankIndex(level);
  const icons = ["pi-star", "pi-compass", "pi-bolt", "pi-heart", "pi-key", "pi-sparkles", "pi-sun", "pi-trophy", "pi-star-fill", "pi-crown"];
  const stage = stageOf(index);
  const name = i18n.t("xp.rank", { stage: i18n.t(`xp.stages.${stage}`), name: i18n.t(`xp.names.${index % NAMES}`) });
  return { name, color: PALETTE[stage]!, icon: icons[stage]! };
};

/**
 * The shape of the level badge grows with the level (D136): a coin, then a shield, a hexagon, a star and a crowned star. The colour still
 * follows the stage of the title (every 20 levels), so higher levels look different in two ways.
 */
const SHAPES = [
  { from: 1, shape: "coin" },
  { from: 10, shape: "shield" },
  { from: 25, shape: "hex" },
  { from: 50, shape: "star" },
  { from: 100, shape: "crown" },
] as const;
const shapeOf = (level: number) => [...SHAPES].reverse().find((s) => level >= s.from)?.shape ?? SHAPES[0].shape;
const nextShapeAt = (level: number): number | null => SHAPES.find((s) => s.from > level)?.from ?? null;

const BADGE_ART = {
  coin: {
    outline: "M20 2 A18 18 0 1 1 20 38 A18 18 0 1 1 20 2Z",
    inset: "M20 7 A13 13 0 1 1 20 33 A13 13 0 1 1 20 7Z",
    facets: "M4 16 A16.5 16.5 0 0 1 24 4 L23 6 A14 14 0 0 0 7 16Z",
    center: 20,
  },
  shield: {
    outline: "M20 2 35 7 33 25 20 38 7 25 5 7Z",
    inset: "M20 7 30 10.5 29 23 20 33 11 23 10 10.5Z",
    facets: "M5 7 20 2 20 7 10 10.5 11 23 7 25Z",
    center: 18.5,
  },
  hex: {
    outline: "M10 3 30 3 39 20 30 37 10 37 1 20Z",
    inset: "M13 8 27 8 33 20 27 32 13 32 7 20Z",
    facets: "M1 20 10 3 30 3 27 8 13 8 7 20Z M33 20 39 20 30 37 27 32Z",
    center: 20,
  },
  star: {
    outline: "M20 2 26 7 36 6 33 14 38 18 33 28 26 31 20 38 14 31 7 28 2 18 7 14 4 6 14 7Z",
    inset: "M20 7 26 12 32 12 29 17 33 19 29 25 24 27 20 32 16 27 11 25 7 19 11 17 8 12 14 12Z",
    facets: "M2 18 7 14 11 17 7 19 11 25 14 31 7 28Z M38 18 33 14 29 17 33 19 29 25 26 31 33 28Z M14 7 20 2 26 7 26 12 20 7 14 12Z",
    center: 18.5,
  },
  crown: {
    outline: "M5 5 13 9 20 1 27 9 35 5 33 16 39 21 33 32 20 39 7 32 1 21 7 16Z",
    inset: "M20 12 29 16 33 22 28 29 20 34 12 29 7 22 11 16Z",
    facets: "M5 5 13 9 20 1 27 9 35 5 33 16 29 16 30 11 26 13 20 7 14 13 10 11 11 16 7 16Z",
    center: 22,
  },
} as const;

export function LevelEmblem({ level }: { level: number }) {
  const art = BADGE_ART[shapeOf(level)];
  const id = useId();
  const number = String(level);
  const fontSize = number.length <= 2 ? 14 : number.length === 3 ? 11 : 9;
  return (
    <svg className="xp-emblem" style={{ "--tier": PALETTE[stageOf(rankIndex(level))] } as React.CSSProperties} viewBox="0 0 40 40" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`${id}-rim`} x2=".75" y2="1">
          <stop stopColor="color-mix(in srgb, var(--tier), #fff 63%)" />
          <stop offset=".46" stopColor="var(--tier)" />
          <stop offset="1" stopColor="color-mix(in srgb, var(--tier), #000 52%)" />
        </linearGradient>
        <linearGradient id={`${id}-face`} x2="0" y2="1">
          <stop stopColor="color-mix(in srgb, var(--tier), #12172a 60%)" />
          <stop offset="1" stopColor="color-mix(in srgb, var(--tier), #090e1b 82%)" />
        </linearGradient>
      </defs>
      <path d={art.outline} fill={`url(#${id}-rim)`} stroke="#0c1020" strokeWidth=".8" strokeLinejoin="round" />
      <path d={art.facets} fill="#fff" opacity=".3" />
      <path d={art.inset} fill={`url(#${id}-face)`} stroke="var(--tier)" strokeOpacity=".55" strokeWidth=".85" />
      <text
        x="20"
        y={art.center + fontSize * 0.36}
        textAnchor="middle"
        fontSize={fontSize}
        textLength={number.length >= 3 ? 17 : undefined}
        lengthAdjust="spacingAndGlyphs"
      >
        {number}
      </text>
    </svg>
  );
}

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

/** a guest sees the warning sign beside the level from this level on (1 = from the first lesson) */
const GUEST_WARNING_FROM_LEVEL = 3;

/**
 * The XP and level of the player in the header, from the server's ledger. A finished lesson shows a small "+XP" and the bar fills
 * smoothly; a new level makes the badge glow once, and every fifth level is also said in a toast.
 */
export function XpBadge({ onNavigate }: { onNavigate?: (path: string) => void }) {
  const { t } = useTranslation();
  const [me, setMe] = useState<Me | null>(null);
  // the one-time TypeWorld invitation: the points to name in it
  const [invite, setInvite] = useState<number | null>(null);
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
            // the lesson that lifts an account to the invitation level tells about TypeWorld: a level is reached once, so the invitation
            // comes once per account (and never twice in one browser); later lessons, other levels and a joined guest never show it
            if (!joined && !r.guest && before.xp.level < WORLD_INVITE_LEVEL && r.xp.level >= WORLD_INVITE_LEVEL && !worldInviteSeen())
              void worldPoints().then((points) => { if (!off && points !== null && !worldInviteSeen()) setInvite(points); });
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
    // logging in turns the guest into an account: the warning sign goes
    window.addEventListener("tg:auth", load);
    return () => {
      off = true;
      window.clearTimeout(clear);
      window.removeEventListener("tg:xp", load);
      window.removeEventListener("tg:auth", load);
    };
  }, []);

  if (!me) return <div className="xp-tracks" aria-hidden="true"><div className="xp-track hdr-xp-loading"><LoadingRing /></div></div>;
  const p = me.xp;
  const tier = rankOf(p.level);
  const pct = Math.round((p.withinLevel / p.threshold) * 100);
  const label = t("xp.label", { level: p.level, rank: tier.name, within: p.withinLevel, threshold: p.threshold, total: p.total });
  const nextBadge = nextShapeAt(p.level);
  const guestWarning = me.guest && p.level >= GUEST_WARNING_FROM_LEVEL;
  return (
    <div className="xp-tracks" aria-label={t("xp.yourLevel")}>
      <div className={`xp-track xp-typing${fx?.levelUp ? " xp-levelup" : ""}`} style={{ "--tier": tier.color } as React.CSSProperties} tabIndex={0} aria-label={guestWarning ? `${label} ${t("xp.guestWarning")}` : label} data-testid="xp-typing">
        <LevelEmblem level={p.level} />
        <span className="xp-body" aria-hidden="true">
          <span className="xp-lv">
            {t("xp.levelShort", { level: p.level })}
            {guestWarning && (
              <span className="xp-guest" data-testid="xp-guest-warning">
                <i className="pi pi-exclamation-triangle" />
                <span className="xp-guest-tip">{t("xp.guestWarning")}</span>
              </span>
            )}
          </span>
          <span className="xp-bar"><span style={{ width: `${pct}%` }} /></span>
        </span>
        {fx && fx.gained > 0 && <span className="xp-gain" key={p.total} aria-hidden="true">+{fx.gained} XP</span>}
        {fx?.levelUp && <Fireworks key={`fw${p.level}`} />}
        <span className="xp-tip" role="tooltip">
          <span className="xp-tip-head">
            <LevelEmblem level={p.level} />
            <span>
              <strong>{tier.name}</strong>
              <br />
              <span className="muted"><i className={`pi ${tier.icon}`} aria-hidden="true" /> {t("xp.levelShort", { level: p.level })}</span>
            </span>
          </span>
          <span className="xp-bar"><span style={{ width: `${pct}%` }} /></span>
          {t("xp.toNext", { within: p.withinLevel, threshold: p.threshold, next: p.level + 1, total: p.total })}
          <br />
          {t("xp.progress", { percent: pct, left: Math.max(0, p.threshold - p.withinLevel), next: p.level + 1 })}
          {nextBadge != null && <><br />{t("xp.nextBadge", { level: nextBadge })}</>}
          <br />
          <span className="muted">{t("xp.rule")}</span>
        </span>
      </div>
      {invite !== null && (
        <WorldInvite
          points={invite}
          onClose={() => setInvite(null)}
          onOpen={() => { setInvite(null); onNavigate?.("/world"); }}
        />
      )}
    </div>
  );
}
