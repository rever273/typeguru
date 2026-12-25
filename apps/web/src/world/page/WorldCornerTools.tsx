import { useTranslation } from 'react-i18next';

/** the buttons in the top left corner of the map: the letter album, the explorer's notebook and an administrator's own two */
export function WorldCornerTools({ albumHint, onAlbum, onExplorer, admin, adminMode, onAdminMode, adminOpen, onAdmin }: {
    /** the album button draws attention to itself for a moment (once) */
    albumHint: boolean;
    onAlbum: () => void;
    onExplorer: () => void;
    admin: boolean;
    adminMode: boolean;
    onAdminMode: () => void;
    adminOpen: boolean;
    onAdmin: () => void;
}) {
    const { t } = useTranslation();
    return (
        <div className="world-admin-tools">
            <button
                type="button"
                className={`btn world-album-open${albumHint ? ' world-album-hint' : ''}`}
                onClick={onAlbum}
                aria-haspopup="dialog"
                title={t('world.album.title')}
            >
                <i className="pi pi-book" aria-hidden="true" /> <span className="world-tool-label">{t('world.album.button')}</span>
            </button>
            <button type="button" className="btn world-explorer-open" onClick={onExplorer} aria-haspopup="dialog" title={t('world.explorer.title')}>
                <i className="pi pi-compass" aria-hidden="true" /> <span className="world-tool-label">{t('world.explorer.button')}</span>
            </button>
            {admin && (
                <>
                    <button
                        type="button"
                        className={`btn world-toggle${adminMode ? ' on' : ''}`}
                        aria-pressed={adminMode}
                        onClick={onAdminMode}
                        aria-label={t('world.adminMode')}
                        title={t(adminMode ? 'world.adminModeHint' : 'world.adminEnable')}
                    >
                        <i className="pi pi-shield" aria-hidden="true" /> <span className="world-tool-label">{t('world.adminMode')}</span>
                    </button>
                    <button type="button" className="btn" onClick={onAdmin} aria-expanded={adminOpen} title={t('world.admin.title')}>
                        <i className="pi pi-ban" aria-hidden="true" /> <span className="world-tool-label">{t('world.admin.open')}</span>
                    </button>
                </>
            )}
        </div>
    );
}
