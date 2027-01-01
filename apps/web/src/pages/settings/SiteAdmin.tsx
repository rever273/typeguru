import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import * as api from '../../api';
import { switchGameBanner } from '../../components/gameBannerState';
import { errorNote, type Note } from '../../i18n/errors';
import { Title } from './controls';

/** D276: what an administrator switches for the whole site; nobody else sees this card. */
export function SiteAdmin() {
    const { t } = useTranslation();
    const [banner, setBanner] = useState<boolean | null>(null);
    const [busy, setBusy] = useState(false);
    const [note, setNote] = useState<Note | null>(null);
    useEffect(() => {
        let gone = false;
        // guests are not asked about; the account card asks the same at this moment, so it is one request
        void api
            .fetchMe()
            .then((me) => (me.user ? api.fetchGameBannerSwitch() : null))
            .then((s) => !gone && s?.admin && setBanner(s.on))
            .catch(() => undefined);
        return () => {
            gone = true;
        };
    }, []);
    if (banner === null) return null;
    const turn = (on: boolean) => {
        setBusy(true);
        setNote(null);
        api.turnGameBanner(on)
            .then((s) => {
                setBanner(s.on);
                // off at once in this tab too; on: the server says for whom
                if (!s.on) switchGameBanner(false);
            })
            .catch((e: unknown) => setNote(errorNote(e)))
            .finally(() => setBusy(false));
    };
    return (
        <div className="card settings-card" data-testid="site-admin">
            <Title icon="pi-shield" text={t('gameBanner.admin')} />
            <label className="check">
                <input type="checkbox" checked={banner} disabled={busy} onChange={(e) => turn(e.target.checked)} data-testid="game-banner-switch" /> <i className="pi pi-gamepad" aria-hidden="true" /> {t('gameBanner.switch')}
            </label>
            <p className="muted small">{t('gameBanner.switchHelp')}</p>
            {note && (
                <p className="notice notice-warning small" role="alert">
                    {note.text()}
                </p>
            )}
        </div>
    );
}
