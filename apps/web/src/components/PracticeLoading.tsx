import type { CSSProperties, ReactNode } from "react";

export function LoadingRing() {
  return <span className="practice-ring" aria-hidden="true" />;
}

/** The first lesson was finished in this browser (KeysGame sets it); the hint is then never shown again. */
export function firstLessonDone(): boolean {
  try { return localStorage.getItem("tg.firstLessonCompleted") === "1"; }
  catch { return false; }
}

type Labels = {
  practice: { preparing: string };
  game: { focusLabel: string; firstLessonHint: string; avgSpeed: string; errorRate: string; nextLetter: string; lastReport: string; tapToType: string };
  report: { autoOpen: string };
};

/**
 * Shared by the initial HTML and the client while waiting for the lesson; the same boxes as the bar of KeysGame, so nothing jumps.
 * `bar` false: the next lesson is the first of its layout, which has no figures and so no tiles.
 * `nextLetter` false: every letter is open, so the focus tile stands alone.
 * `intro`: the first lesson's hint, in the place KeysGame shows it; drawn early it is the page's largest text (LCP), and the game's own copy is no larger.
 */
export function PracticeLoading({ labels, keyCount = 26, bar = true, nextLetter = true, intro = false, keyboard = <div className="typing-keyboard practice-loading-keyboard" aria-hidden="true" /> }: { labels: Labels; keyCount?: number; bar?: boolean; nextLetter?: boolean; intro?: boolean; keyboard?: ReactNode }) {
  const { game, practice } = labels;
  const tile = (className: string, label: string) => <div key={className} className={`kbar-tile ${className}`}>
    <span className="kbar-label">{label}{className === "kbar-speed" && <span className="kbar-units" aria-hidden="true"><button disabled>CPM</button><button disabled>WPM</button></span>}</span><LoadingRing />
  </div>;
  return <div className="typing-game keys-game practice-layout practice-loading" role="status" data-testid="practice-loading">
    <div className="typing-game-bar">
      <div className="kbar-head">
        <span className="kbar-lesson">{practice.preparing}</span>
        <span className="kbar-tools" aria-hidden="true">
          <button className="kbar-tool" disabled><i className="pi pi-question" /></button>
          <button className="kbar-tool" disabled><i className="pi pi-pause" /></button>
        </span>
      </div>
      {bar && <div className="kbar-grid">
        <div className="kbar-letters">{tile(`kbar-letter ${nextLetter ? "kbar-mini" : "kbar-whole"}`, game.focusLabel)}{nextLetter && tile("kbar-letter kbar-next kbar-mini", game.nextLetter)}</div>
        {tile("kbar-speed", game.avgSpeed)}
        {tile("kbar-errors", game.errorRate)}
        <div className="kbar-tile kbar-report" aria-hidden="true">
          <button className="kbar-report-open" disabled><i className="pi pi-chart-bar" /><span className="kbar-label">{game.lastReport}</span></button>
          <label className="keys-show-stats"><input type="checkbox" disabled /> {labels.report.autoOpen}</label>
        </div>
      </div>}
    </div>
    <div className="practice-loading-keys" aria-hidden="true">
      <div className="keys-chips keys-chips-row" style={{ "--n": keyCount } as CSSProperties}>
        {Array.from({ length: keyCount }, (_, index) => <span className="keys-chip-cell" key={index}>
          <span className="keys-chip keys-heat-key off">&nbsp;</span>
          <span className="keys-chip-num">{index + 1}</span>
        </span>)}
      </div>
      <LoadingRing />
    </div>
    <div className="typing-stage" aria-hidden="true">
      <div className="keys-text practice-loading-text"><LoadingRing /></div>
      <div className="lesson-progress" />
      <button className="btn btn-primary keys-tap practice-loading-tap" disabled>{game.tapToType}</button>
    </div>
    {intro && <p className="keys-intro practice-loading-intro" aria-hidden="true">{game.firstLessonHint}</p>}
    {keyboard}
  </div>;
}
