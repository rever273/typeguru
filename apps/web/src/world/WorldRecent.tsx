import { useTranslation } from 'react-i18next';
import { useDragScroll } from './useDragScroll';

/** the blocks used last, newest first, in one row that scrolls sideways */
export function WorldRecent({ ids, chosen, icons, name, onPick }: {
    ids: readonly string[];
    chosen: string | null;
    icons: Readonly<Record<string, string>>;
    name: (id: string) => string;
    onPick: (id: string) => void;
}) {
    const { t } = useTranslation();
    const row = useDragScroll<HTMLDivElement>();
    return (
        <div className="world-recent" role="group" aria-label={t('world.recent')} ref={row}>
            {ids.map((id) => (
                <button key={id} type="button" className={`world-chip${id === chosen ? ' on' : ''}`} onClick={() => onPick(id)} title={name(id)} aria-label={name(id)}>
                    {icons[id] ? <img src={icons[id]} alt="" draggable={false} /> : <span className="world-icon-empty" />}
                </button>
            ))}
        </div>
    );
}
