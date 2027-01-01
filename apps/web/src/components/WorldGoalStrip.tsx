import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { fetchWorldState } from '../api';
import { currentLocale } from '../i18n';
import { movesByHand } from './useSteady';
import { goalKey, goalProgress, readGoal, saveGoal, type GoalQuote } from './worldGoal';

const scenario = import.meta.env.DEV ? new URLSearchParams(location.search).get('goalPreview') : null;
const preview = scenario === 'goal-ready' || scenario === 'goal-saving';

export function usePracticeGoal(tag?: string | null) {
    const [snapshot, setSnapshot] = useState<{ tag: string; goal: GoalQuote; balance: number }>();
    const request = useRef(0);
    const refresh = (owner: string) => {
        const ticket = ++request.current;
        if (preview) {
            setSnapshot({ tag: owner, goal: { project: { kind: 'idea', id: 'gardenSeat' }, points: 500 },
                balance: scenario === 'goal-ready' ? 510 : 320 });
            return;
        }
        const goal = readGoal(owner);
        if (!goal) { setSnapshot(undefined); return; }
        const pending = fetchWorldState();
        void pending.then(state => {
            if (ticket === request.current) setSnapshot({ tag: owner, goal, balance: state.wallet.balance });
        }, () => { if (ticket === request.current) setSnapshot(undefined); });
        return pending;
    };
    useEffect(() => {
        if (!tag) return;
        void refresh(tag);
        const sync = (e: StorageEvent) => { if (e.key === goalKey(tag)) void refresh(tag); };
        window.addEventListener('storage', sync);
        return () => { request.current++; window.removeEventListener('storage', sync); };
    }, [tag]);
    return {
        snapshot: snapshot?.tag === tag ? snapshot : undefined,
        refresh: () => tag ? refresh(tag) : undefined,
        remove: () => {
            if (tag && (preview || saveGoal(tag, null))) {
                request.current++;
                setSnapshot(undefined);
            }
        },
    };
}

export function WorldGoalStrip({ model, onNavigate }: {
    model: ReturnType<typeof usePracticeGoal>; onNavigate: (path: string) => void;
}) {
    const { t } = useTranslation();
    if (!model.snapshot) return null;
    const { goal, balance } = model.snapshot;
    const { project } = goal;
    const { remaining, percent } = goalProgress(goal, balance);
    const name = project.kind === 'home' ? t('world.home.families.' + project.recipe.family) : t('world.ideas.items.' + project.id + '.name');
    const fmt = (n: number) => n.toLocaleString(currentLocale());
    const open = () => onNavigate(preview ? '/world' : '/world?goal=1');
    return <div className={remaining ? 'world-goal-strip' : 'world-goal-strip is-ready'} data-testid="world-goal-strip">
        <i className="pi pi-hammer" aria-hidden="true" />
        <button type="button" className="world-goal-link" onClick={open}>
            {name}
        </button>
        <span title={t(project.kind === 'idea' ? 'world.goal.basePrice' : 'world.goal.estimate')}>{fmt(balance)} / {fmt(goal.points)}</span>
        <progress value={percent} max={100} aria-label={name} />
        {remaining > 0 && <span>{t('world.goal.remaining', { n: fmt(remaining) })}</span>}
        <button type="button" className="world-goal-remove" aria-label={t('world.goal.remove')} title={t('world.goal.remove')} onClick={() => { movesByHand(); model.remove(); }}>
            <i className="pi pi-times" aria-hidden="true" />
        </button>
    </div>;
}
