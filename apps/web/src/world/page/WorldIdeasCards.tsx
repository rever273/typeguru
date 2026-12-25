import { useTranslation } from 'react-i18next';
import type { WorldHomeState } from '@typeguru/contracts';
import type { WorldEngine } from '../engine';
import type { GuideProject } from '../guide';
import { CompletedHomePicture } from '../WorldHomePanel';

/** what a person already has, shown inside the Ideas window: the buildings being followed (an unfinished home first) and the own home */

export function ProjectList({ projects, home, onResume, onRemove }: {
    projects: GuideProject[];
    /** an unfinished home counts as one of the two */
    home: boolean;
    /** null: the home */
    onResume: (index: number | null) => void;
    onRemove: (index: number) => void;
}) {
    const { t } = useTranslation();
    return (
        <div className="world-projects">
            <strong>{t('world.guide.projects')} {projects.length + Number(home)}/2</strong>
            {home && <button type="button" className="btn" onClick={() => onResume(null)}>
                <i className="pi pi-home" aria-hidden="true" /> {t('world.myHome.button')}
            </button>}
            {projects.map((g, i) => {
                const name = t(`world.ideas.items.${g.id}.name`);
                return <span key={i} className="world-project">
                    <button type="button" className="btn" onClick={() => onResume(i)} title={t('world.guide.show')}>
                        <i className="pi pi-compass" aria-hidden="true" /> {name} ({g.anchor.x}, {g.anchor.z})
                    </button>
                    <button type="button" className="btn" onClick={() => onRemove(i)} aria-label={t('world.guide.stop') + ' ' + name} title={t('world.guide.stop')}>
                        <i className="pi pi-times" aria-hidden="true" />
                    </button>
                </span>;
            })}
        </div>
    );
}

export function HomeCard({ home, engine, onGo, onContinue, onSettings }: { home: WorldHomeState; engine: WorldEngine; onGo: () => void; onContinue: () => void; onSettings: () => void }) {
    const { t } = useTranslation();
    return (
        <div className="world-home-card" role="region" aria-label={t('world.myHome.title')}>
            <strong>{t('world.myHome.title')}</strong>
            <div className="world-home-card-preview">
                <CompletedHomePicture home={home} engine={engine} />
            </div>
            <p className="muted">{t(`world.myHome.status.${home.status}`)}</p>
            <div className="world-try-actions">
                <button type="button" className="btn btn-primary" onClick={onGo}>
                    <i className="pi pi-home" aria-hidden="true" /> {t('world.myHome.go')}
                </button>
                {home.status !== 'completed' && (
                    <button type="button" className="btn" onClick={onContinue}>
                        {t('world.myHome.continue')}
                    </button>
                )}
                <button type="button" className="btn" onClick={onSettings}>
                    {t('world.myHome.settings')}
                </button>
            </div>
        </div>
    );
}
