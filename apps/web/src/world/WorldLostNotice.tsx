import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { WorldLost } from '@typeguru/contracts';
import { fetchWorldLost, restoreWorldLost } from '../api';
import { currentLocale } from '../i18n';
import { store } from './worldPageConfig';

/** the newest removal the person has already answered (put back or left as it is) */
const SEEN_KEY = 'tg_world_lost_seen';
/** asked once per page: the notice comes and goes with the other windows */
let asked: { viewer: string; answer: Promise<WorldLost> } | null = null;

/** D226: "others removed N of your blocks": show the place, put them back for nothing, or leave it so. Who removed them is not said. */
export function WorldLostNotice({ viewer, onShow, onRestored }: { viewer: string; onShow: (x: number, z: number) => void; onRestored: () => void }) {
    const { t } = useTranslation();
    const [lost, setLost] = useState<WorldLost | null>(null);
    const [busy, setBusy] = useState(false);
    const [result, setResult] = useState<{ restored: number; left: number } | 'error' | null>(null);
    const fmt = (n: number) => n.toLocaleString(currentLocale());
    const seenKey = `${SEEN_KEY}.${viewer}`;
    useEffect(() => {
        let off = false;
        if (asked?.viewer !== viewer) asked = { viewer, answer: fetchWorldLost() };
        asked.answer.then(
            (r) => !off && r.count > 0 && (r.last ?? 0) > store.get<number>(seenKey, 0) && setLost(r),
            () => { asked = null; },
        );
        return () => { off = true; };
    }, [viewer, seenKey]);
    if (!lost) return null;
    const close = () => {
        store.set(seenKey, lost.last ?? 0);
        setLost(null);
    };
    const restore = async () => {
        setBusy(true);
        try {
            const total = { restored: 0, left: 0 };
            // steps of up to 100, from the newest removal back
            let before: number | undefined;
            for (let i = 0; i < 20; i++) {
                const r = await restoreWorldLost(before);
                total.restored += r.restored;
                total.left += r.left;
                if (!r.next) break;
                before = r.next;
            }
            store.set(seenKey, lost.last ?? 0);
            setResult(total);
            onRestored();
        } catch {
            setResult('error');
        } finally {
            setBusy(false);
        }
    };
    return (
        <div className="world-warn world-lost" role="status">
            <strong>{t('world.lost.title')}</strong>
            <p>
                {result === 'error'
                    ? t('world.errors.generic')
                    : result
                      ? t(result.left ? 'world.lost.partly' : 'world.lost.done', { n: fmt(result.restored), left: fmt(result.left) })
                      : t('world.lost.text', { n: lost.count >= 100 ? '100+' : fmt(lost.count) })}
            </p>
            <div>
                {(!result || result === 'error') && (
                    <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void restore()}>
                        <i className="pi pi-undo" aria-hidden="true" /> {t('world.lost.restore')}
                    </button>
                )}
                {lost.x !== undefined && lost.z !== undefined && (
                    <button type="button" className="btn" onClick={() => onShow(lost.x!, lost.z!)}>
                        <i className="pi pi-compass" aria-hidden="true" /> {t('world.lost.show')}
                    </button>
                )}
                <button type="button" className="btn" disabled={busy} onClick={close}>
                    {t(result && result !== 'error' ? 'world.gotIt' : 'world.lost.leave')}
                </button>
            </div>
        </div>
    );
}
