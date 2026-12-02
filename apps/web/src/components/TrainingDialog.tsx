import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { RecommendationAction, TrainingRecommendation, TrainingTargetField } from "@typeguru/contracts";
import { TRAINING_SPEED_GUIDE } from "@typeguru/contracts";
import { answerTrainingRecommendation, ApiRequestError } from "../api";

export function TrainingDialog({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { t } = useTranslation();
  useEffect(() => {
    const element = dialog.current;
    const previous = document.activeElement;
    element?.showModal();
    return () => {
      element?.close();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);
  return <dialog ref={dialog} className="card training-dialog" aria-label={title} onCancel={(event) => { event.preventDefault(); close(); }}>
    <button type="button" className="keys-report-x" onClick={close} aria-label={t("report.close")} autoFocus><i className="pi pi-times" aria-hidden="true" /></button>
    <h3><i className="pi pi-lightbulb training-title-icon" aria-hidden="true" /> {title}</h3>
    {children}
  </dialog>;
}

const fieldLabels = { typingKeysTargetWpm: "settings.target", typingKeysGoalWpm: "settings.goal", typingKeysMinAccuracy: "settings.accuracy" } as const;

export function RecommendationDialog({ offer, continuePractice, customize }: { offer: TrainingRecommendation; continuePractice: () => void; customize: () => void }) {
  const { t, i18n } = useTranslation();
  const [selected, setSelected] = useState<TrainingTargetField[]>(() => offer.changes.map((change) => change.field));
  const goal = offer.changes.find((change) => change.field === "typingKeysGoalWpm");
  const unlock = offer.changes.find((change) => change.field === "typingKeysTargetWpm");
  const [goalWpm, setGoalWpm] = useState(goal?.proposed);
  const applyGoal = selected.includes("typingKeysGoalWpm");
  const applyUnlock = selected.includes("typingKeysTargetWpm");
  const incompatible = goal && unlock && (applyGoal || applyUnlock)
    && (applyUnlock ? unlock.proposed : unlock.current) >= (applyGoal ? goalWpm ?? goal.proposed : goal.current);
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const [error, setError] = useState(false);
  const num = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 });
  const reason = offer.changes.some((c) => c.field === "typingKeysTargetWpm" && c.proposed < c.current) ? "training.lowerReason"
    : offer.changes.some((c) => c.field === "typingKeysTargetWpm") ? "training.higherReason"
    : goal ? (goal.proposed < goal.current ? "training.lowerGoalReason" : "training.goalReason") : "training.accuracyReason";
  async function respond(action: RecommendationAction["action"], afterwards = continuePractice) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError(false);
    try {
      await answerTrainingRecommendation({ lessonId: offer.lessonId, action, ...(action === "apply" ? { fields: selected, ...(applyGoal && goal?.options?.length ? { goalWpm } : {}) } : {}) });
      afterwards();
    } catch (e) {
      if (action === "dismiss") afterwards();
      else if (e instanceof ApiRequestError && e.status === 409) customize();
      else setError(true);
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  return <TrainingDialog title={t("training.title")} close={() => void respond("dismiss")}>
    <p>{t(reason)}</p>
    <p className="muted">{t("training.observed", { speed: num.format(offer.wpm), accuracy: num.format(offer.accuracy) })}</p>
    {unlock?.practiceLetters?.length ? <p>{t("training.practiceLetters", { letters: unlock.practiceLetters.map((letter) => letter.toUpperCase()).join(", ") })}</p> : null}
    {unlock && unlock.proposed < unlock.current && <p className="muted">{t("training.revisitUnlock")}</p>}
    <fieldset className="training-changes" disabled={busy}>
      <legend>{t("training.select")}</legend>
      {offer.changes.map((change) => {
        const unit = change.field === "typingKeysMinAccuracy" ? "%" : " WPM";
        const choosing = change.field === "typingKeysGoalWpm" && change.options && change.options.length > 1;
        return <div key={change.field}>
          <label className="check">
            <input type="checkbox" checked={selected.includes(change.field)} onChange={(event) => setSelected(event.target.checked ? [...selected, change.field] : selected.filter((field) => field !== change.field))} />
            {t(fieldLabels[change.field])} <strong>{num.format(change.current)} → {num.format(choosing ? goalWpm ?? change.proposed : change.proposed)}{unit}</strong>
          </label>
          {choosing && <select aria-label={t("training.chooseGoal")} value={goalWpm} disabled={!applyGoal} onChange={(event) => setGoalWpm(Number(event.target.value))}>
            {change.options?.map((value) => <option key={value} value={value}>{num.format(value)} WPM</option>)}
          </select>}
        </div>;
      })}
    </fieldset>
    {incompatible && <p role="status">{t("training.speedDependency")}</p>}
    {error && <p role="alert">{t("training.saveFailed")}</p>}
    <div className="actions">
      <button type="button" className="btn btn-primary" disabled={busy || !selected.length || Boolean(incompatible)} onClick={() => void respond("apply")}><i className="pi pi-check" aria-hidden="true" /> {t("training.apply")}</button>
      <button type="button" className="btn" disabled={busy} onClick={() => void respond("dismiss")}><i className="pi pi-clock" aria-hidden="true" /> {t("practice.notNow")}</button>
      <button type="button" className="btn" disabled={busy} onClick={() => void respond("dismiss", customize)}><i className="pi pi-cog" aria-hidden="true" /> {t("training.customize")}</button>
    </div>
    <button type="button" className="btn" disabled={busy} onClick={() => void respond("disable")}><i className="pi pi-bell-slash" aria-hidden="true" /> {t("training.disable")}</button>
  </TrainingDialog>;
}

const levelIcons = { starting: "pi-play", learning: "pi-book", intermediate: "pi-chart-line", experienced: "pi-star", advanced: "pi-trophy" } as const;

const range = ([from, to]: readonly [number, number | null]) => to === null ? `${from}+` : `${from}–${to}`;

export function TrainingHelp({ complete, close }: { complete: boolean; close: () => void }) {
  const { t } = useTranslation();
  return <TrainingDialog title={t("training.helpTitle")} close={close}>
    <ul className="training-help-list">
      <li><i className={`pi ${complete ? "pi-check-circle" : "pi-gauge"}`} aria-hidden="true" /><span>{t(complete ? "training.fullHelp" : "training.unlockHelp")}</span></li>
      <li><i className="pi pi-flag" aria-hidden="true" /><span>{t("training.goalHelp")}</span></li>
      <li><i className="pi pi-bullseye" aria-hidden="true" /><span>{t("training.accuracyHelp")}</span></li>
    </ul>
    <p className="muted small">{t("training.exampleHelp")}</p>
    <div className="training-table">
      <table className="data-table"><thead><tr>
        <th scope="col" className="training-level"><i className="pi pi-user" aria-hidden="true" /> {t("training.level")}</th>
        <th scope="col"><i className="pi pi-bolt" aria-hidden="true" /> {t("report.yourSpeed")}<small>WPM</small></th>
        {!complete && <th scope="col"><i className="pi pi-gauge" aria-hidden="true" /> {t("settings.target")}<small>WPM</small></th>}
        <th scope="col"><i className="pi pi-flag" aria-hidden="true" /> {t("settings.goal")}<small>WPM</small></th></tr></thead>
        <tbody>{TRAINING_SPEED_GUIDE.map((example) => <tr key={example.label}>
          <th scope="row" className="training-level"><i className={`pi ${levelIcons[example.label]}`} aria-hidden="true" /> {t(`training.${example.label}`)}</th>
          <td className="c">{range(example.speed)}</td>{!complete && <td className="c">{range(example.unlock)}</td>}<td className="c">{range(example.goal)}</td></tr>)}</tbody></table>
    </div>
  </TrainingDialog>;
}
