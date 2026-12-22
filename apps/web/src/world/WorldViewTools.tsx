import { useTranslation } from 'react-i18next';

/** the view and settings buttons of TypeWorld: drag mode, centre, the latest build, cut-away, small map; the look, sound, lag report and help */
export function WorldViewTools(p: {
    dragRotate: boolean; onDragRotate: () => void; onCentre: () => void; onLastBuild: () => void;
    cut: boolean; onCut: () => void; mapOpen: boolean; onMap: () => void;
    quality: 'beautiful' | 'simple'; onQuality: () => void; soundOn: boolean; onSound: () => void;
    reportOpen: boolean; onReport: () => void; help: boolean; onHelp: () => void;
}) {
    const { dragRotate, onDragRotate, onCentre, onLastBuild, cut, onCut, mapOpen, onMap, quality, onQuality, soundOn, onSound, reportOpen, onReport, help, onHelp } = p;
    const { t } = useTranslation();
    return (
        <>
            <div className="world-tool-group">
                <button
                    type="button"
                    className={`btn world-toggle${dragRotate ? ' on' : ''}`}
                    aria-pressed={dragRotate}
                    onClick={onDragRotate}
                    title={t(dragRotate ? 'world.dragRotateHint' : 'world.dragPanHint')}
                >
                    <i className={`pi ${dragRotate ? 'pi-sync' : 'pi-arrows-alt'}`} aria-hidden="true" />{' '}
                    <span className="world-tool-label">{t(dragRotate ? 'world.dragRotate' : 'world.dragPan')}</span>
                </button>
                <button type="button" className="btn" onClick={onCentre} title={t('world.centre')}>
                    <i className="pi pi-compass" aria-hidden="true" /> <span className="world-tool-label">{t('world.centre')}</span>
                </button>
                <button type="button" className="btn" onClick={onLastBuild} title={t('world.lastBuildHint')}>
                    <i className="pi pi-building" aria-hidden="true" /> <span className="world-tool-label">{t('world.lastBuild')}</span>
                </button>
                <button type="button" className={`btn world-toggle${cut ? ' on' : ''}`} onClick={onCut} aria-pressed={cut} title={t('world.cut.hint')}>
                    <i className="pi pi-layers" aria-hidden="true" /> <span className="world-tool-label">{t('world.cut.button')}</span>
                </button>
                <button type="button" className="btn" onClick={onMap} aria-pressed={mapOpen} title={t(mapOpen ? 'world.map.hide' : 'world.map.show')}>
                    <i className="pi pi-map" aria-hidden="true" /> <span className="world-tool-label">{t(mapOpen ? 'world.map.hide' : 'world.map.show')}</span>
                </button>
            </div>
            <div className="world-tool-group">
                {/* D145: the button names the look a click switches to */}
                <button
                    type="button"
                    className="btn"
                    onClick={onQuality}
                    title={t(quality === 'beautiful' ? 'world.qualitySimpleHint' : 'world.qualityBeautifulHint')}
                >
                    <i className={`pi ${quality === 'beautiful' ? 'pi-image' : 'pi-sparkles'}`} aria-hidden="true" />{' '}
                    <span className="world-tool-label">{t(quality === 'beautiful' ? 'world.qualitySimple' : 'world.qualityBeautiful')}</span>
                </button>
                <button type="button" className="btn" onClick={onSound} aria-pressed={soundOn} title={t('world.sound')} aria-label={t('world.sound')}>
                    <i className={soundOn ? 'pi pi-volume-up' : 'pi pi-volume-off'} aria-hidden="true" />
                </button>
                <button type="button" className="btn" onClick={onReport} aria-expanded={reportOpen} title={t('world.report.hint')} aria-label={t('world.report.open')}>
                    <i className="pi pi-exclamation-triangle" aria-hidden="true" />
                </button>
                <button type="button" className="btn" onClick={onHelp} data-world-help="" aria-expanded={help} title={t('world.help')}>
                    <i className="pi pi-question-circle" aria-hidden="true" /> <span className="world-tool-label">{t('world.help')}</span>
                </button>
            </div>
        </>
    );
}
