import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import * as api from '../api';

let loaded: Promise<ReadonlySet<string>> | null = null;
/** the public seeds of the administrators, asked once per page load (the answer is also kept by the browser for a few minutes) */
const adminSeeds = (): Promise<ReadonlySet<string>> =>
    (loaded ??= api.fetchAdminSeeds().then((r) => new Set(r.seeds), () => { loaded = null; return new Set<string>(); }));

export function useAdminSeeds(): ReadonlySet<string> {
    const [seeds, setSeeds] = useState<ReadonlySet<string>>(new Set());
    useEffect(() => {
        let live = true;
        void adminSeeds().then((s) => live && setSeeds(s));
        return () => { live = false; };
    }, []);
    return seeds;
}

/** the badge of an administrator next to a name */
export function AdminBadge() {
    const { t } = useTranslation();
    return <small className="badge admin-badge" data-testid="admin-badge">{t('common.admin')}</small>;
}
