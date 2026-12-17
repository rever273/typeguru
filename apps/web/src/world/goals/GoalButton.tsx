import { useTranslation } from 'react-i18next';
import type { ProjectRef } from '../../components/worldGoal';
import { quoteProject, type useProjectGoal } from './projectGoal';

export type GoalControl = ReturnType<typeof useProjectGoal>;
export function GoalButton({ control, project }: { control: GoalControl; project: ProjectRef }) {
    const { t } = useTranslation();
    if (!control.ready) return null;
    const saved = control.goal?.project;
    const selected = saved && JSON.stringify(saved) === JSON.stringify(project);
    return <button type="button" className="btn btn-sm world-goal-button" aria-pressed={!!selected}
        onClick={() => {
            if (selected) control.set(null);
            else {
                const quote = quoteProject(project);
                if (quote) control.set(quote);
            }
        }}>
        <i className={selected ? 'pi pi-check' : 'pi pi-bookmark'} aria-hidden="true" />
        {t(selected ? 'world.goal.selected' : saved ? 'world.goal.replace' : 'world.goal.choose')}
    </button>;
}
