import { capital } from "./letterCase";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { RecommendationAction, TrainingRecommendation, TrainingTargetField } from "@typeguru/contracts";
import { TRAINING_SPEED_GUIDE } from "@typeguru/contracts";
import { answerTrainingRecommendation, ApiRequestError } from "../api";
import { fmtSpeed, useSpeedUnit, type SpeedUnit } from "./KeyMeters";
import { useOutsideClose } from "./outside";

export function SettingsDialog({ title, icon = "pi-lightbulb", children, close }: { title: string; icon?: string; children: ReactNode; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const outside = useOutsideClose(close);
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
  return <dialog ref={dialog} className="card training-dialog" aria-label={title} {...outside} onCancel={(event) => { event.preventDefault(); close(); }}>
    <button type="button" className="keys-report-x" onClick={close} aria-label={t("report.close")} autoFocus><i className="pi pi-times" aria-hidden="true" /></button>
    <h3><i className={`pi ${icon} training-title-icon`} aria-hidden="true" /> {title}</h3>
    {children}
  </dialog>;
}

const fieldLabels = { typingKeysTargetWpm: "settings.target", typingKeysGoalWpm: "settings.goal", typingKeysMinAccuracy: "settings.accuracy" } as const;

export function RecommendationDialog({ offer, continuePractice, customize }: { offer: TrainingRecommendation; continuePractice: () => void; customize: () => void }) {
  const { t, i18n } = useTranslation();
  const [speedUnit] = useSpeedUnit();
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
  return <SettingsDialog title={t("training.title")} close={() => void respond("dismiss")}>
    <p className="training-reason">{t(reason)}</p>
    <p className="training-observed">{t("training.observed", { speed: fmtSpeed(offer.wpm * 5, speedUnit), accuracy: num.format(offer.accuracy) })}</p>
    {unlock?.practiceLetters?.length ? <p>{t("training.practiceLetters", { letters: unlock.practiceLetters.map((letter) => capital(letter)).join(", ") })}</p> : null}
    {unlock && unlock.proposed < unlock.current && <p className="muted">{t("training.revisitUnlock")}</p>}
    <fieldset className="training-changes" disabled={busy}>
      <legend>{t("training.select")}</legend>
      {offer.changes.map((change) => {
        // speeds are kept in WPM and written in the chosen unit
        const accuracy = change.field === "typingKeysMinAccuracy";
        const show = (v: number) => (accuracy ? `${num.format(v)}%` : fmtSpeed(v * 5, speedUnit));
        const choosing = change.field === "typingKeysGoalWpm" && change.options && change.options.length > 1;
        return <div key={change.field} className={`training-change${selected.includes(change.field) ? " on" : ""}`}>
          <label className="check">
            <input type="checkbox" checked={selected.includes(change.field)} onChange={(event) => setSelected(event.target.checked ? [...selected, change.field] : selected.filter((field) => field !== change.field))} />
            {t(fieldLabels[change.field])} <strong>{show(change.current)} → {show(choosing ? goalWpm ?? change.proposed : change.proposed)}</strong>
          </label>
          {choosing && <select aria-label={t("training.chooseGoal")} value={goalWpm} disabled={!applyGoal} onChange={(event) => setGoalWpm(Number(event.target.value))}>
            {change.options?.map((value) => <option key={value} value={value}>{fmtSpeed(value * 5, speedUnit)}</option>)}
          </select>}
        </div>;
      })}
    </fieldset>
    {incompatible && <p role="status">{t("training.speedDependency")}</p>}
    {error && <p role="alert">{t("training.saveFailed")}</p>}
    <div className="actions training-actions">
      <button type="button" className="btn btn-primary" disabled={busy || !selected.length || Boolean(incompatible)} onClick={() => void respond("apply")}><i className="pi pi-check" aria-hidden="true" /> {t("training.apply")}</button>
      <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => void respond("dismiss")}><i className="pi pi-clock" aria-hidden="true" /> {t("practice.notNow")}</button>
      <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => void respond("dismiss", customize)}><i className="pi pi-cog" aria-hidden="true" /> {t("training.customize")}</button>
    </div>
    <button type="button" className="training-off" disabled={busy} onClick={() => void respond("disable")}><i className="pi pi-bell-slash" aria-hidden="true" /> {t("training.disable")}</button>
  </SettingsDialog>;
}

const levelIcons = { starting: "pi-play", learning: "pi-book", intermediate: "pi-chart-line", experienced: "pi-star", advanced: "pi-trophy" } as const;

/** a WPM range of the guide, in the chosen unit */
const range = ([from, to]: readonly [number, number], unit: SpeedUnit) => {
  const v = (wpm: number) => fmtSpeed(wpm * 5, unit, false);
  return `${v(from)}–${v(to)}`;
};
/** the last row, to show where the scale ends: above the highest target a person can set, so it has none and advises nothing */
const FASTEST_WPM = [150, 200] as const;

export function TrainingHelp({ complete, close }: { complete: boolean; close: () => void }) {
  const { t } = useTranslation();
  const [unit] = useSpeedUnit();
  const U = unit.toUpperCase();
  return <SettingsDialog title={t("training.helpTitle")} close={close}>
    <ul className="training-help-list">
      <li><i className={`pi ${complete ? "pi-check-circle" : "pi-gauge"}`} aria-hidden="true" /><span>{t(complete ? "training.fullHelp" : "training.unlockHelp")}</span></li>
      <li><i className="pi pi-flag" aria-hidden="true" /><span>{t("training.goalHelp")}</span></li>
      <li><i className="pi pi-bullseye" aria-hidden="true" /><span>{t("training.accuracyHelp")}</span></li>
    </ul>
    <p className="muted small">{t("training.exampleHelp")}</p>
    <div className="training-table">
      <table className="data-table"><thead><tr>
        <th scope="col" className="training-level"><i className="pi pi-user" aria-hidden="true" /> {t("training.level")}</th>
        <th scope="col"><i className="pi pi-bolt" aria-hidden="true" /> {t("report.yourSpeed")}<small>{U}</small></th>
        {!complete && <th scope="col"><i className="pi pi-gauge" aria-hidden="true" /> {t("settings.target")}<small>{U}</small></th>}
        <th scope="col"><i className="pi pi-flag" aria-hidden="true" /> {t("settings.goal")}<small>{U}</small></th></tr></thead>
        <tbody>{TRAINING_SPEED_GUIDE.map((example) => <tr key={example.label}>
          <th scope="row" className="training-level"><i className={`pi ${levelIcons[example.label]}`} aria-hidden="true" /> {t(`training.${example.label}`)}</th>
          <td className="c">{range(example.speed, unit)}</td>{!complete && <td className="c">{range(example.unlock, unit)}</td>}<td className="c">{range(example.goal, unit)}</td></tr>)}
          <tr>
            <th scope="row" className="training-level"><i className="pi pi-crown" aria-hidden="true" /> {t("training.fastest")}</th>
            <td className="c">{range(FASTEST_WPM, unit)}</td>{!complete && <td className="c">—</td>}<td className="c">—</td>
          </tr></tbody></table>
    </div>
  </SettingsDialog>;
}

/** what the sliders of the lesson text do, and that the test does not use them (D245) */
export function LessonTextHelp({ close }: { close: () => void }) {
  const { t } = useTranslation();
  const row = (icon: string, name: string, text: string) => <li><i className={`pi ${icon}`} aria-hidden="true" /><span><b>{name}.</b> {text}</span></li>;
  return <SettingsDialog title={t("settings.textHelpTitle")} close={close}>
    <p>{t("settings.textHelpPractice")}</p>
    <ul className="training-help-list">
      {row("pi-plus-circle", t("settings.words"), t("settings.textHelpWords"))}
      {row("pi-arrow-up", t("settings.capitals"), t("settings.textHelpCapitals"))}
      {row("pi-exclamation-circle", t("settings.punctuation"), t("settings.textHelpPunctuation"))}
      {row("pi-hashtag", t("settings.numbers"), t("settings.textHelpNumbers"))}
    </ul>
    <p className="muted small">{t("settings.textHelpCounts")}</p>
  </SettingsDialog>;
}
