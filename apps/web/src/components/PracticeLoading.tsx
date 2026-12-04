import type { CSSProperties, ReactNode } from "react";

export function LoadingRing() {
  return <span className="practice-ring" aria-hidden="true" />;
}

type Labels = {
  practice: { preparing: string };
  game: { focusLabel: string; avgSpeed: string; errorRate: string; nextLetter: string; pause: string; lastReport: string; tapToType: string };
  report: { showReportShort: string };
};

/** Shared by the initial HTML and the client while waiting for the lesson. */
export function PracticeLoading({ labels, keyCount = 26, help, keyboard = <div className="typing-keyboard practice-loading-keyboard" aria-hidden="true" /> }: { labels: Labels; keyCount?: number; help?: string; keyboard?: ReactNode }) {
  const { game, practice } = labels;
  return <div className="typing-game keys-game practice-layout practice-loading" role="status" data-testid="practice-loading">
    <div className="typing-game-bar">
      <div className="kbar-head"><span className="kbar-lesson">{practice.preparing}</span></div>
      <div className="kbar-grid">
        {[
          ["kbar-letter", game.focusLabel], ["kbar-speed", game.avgSpeed],
          ["kbar-errors", game.errorRate], ["kbar-letter kbar-next", game.nextLetter],
        ].map(([className, label]) => <div key={className} className={`kbar-tile ${className}`}>
          <span className="kbar-label">{label}{className === "kbar-speed" && <span className="kbar-units" aria-hidden="true"><button disabled>CPM</button><button disabled>WPM</button></span>}</span><LoadingRing />
        </div>)}
        <div className="actions kbar-actions" aria-hidden="true">
          <button className="btn" disabled><i className="pi pi-pause" /> {game.pause} (F2)</button>
          <button className="btn" disabled><i className="pi pi-chart-bar" /> {game.lastReport}</button>
          <label className="keys-show-stats"><input type="checkbox" disabled /> {labels.report.showReportShort}</label>
        </div>
      </div>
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
    <p className="muted small practice-loading-help" aria-hidden="true">{help}</p>
    {keyboard}
  </div>;
}
