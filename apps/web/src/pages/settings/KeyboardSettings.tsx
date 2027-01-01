/** The drawn keyboard: its layout, finger zones, shape, hands and size, with a preview (all kept in this browser). */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { defaultKeyboardLayout, KEY_ZONES, readAngleMod, saveAngleMod, readKeyZones, saveKeyZones, keyboardLayoutGroups, keyboardLayouts, keyboardViews, readKeyboardLayout, readKeyboardView, saveKeyboardLayout, saveKeyboardView, HandSample, STANDARD_LAYOUT, TypingKeyboard, type KeyboardView } from '../../components/TypingKeyboard';
import { shownKeyboardView, toggleKeyboardView } from '../../components/keyboardGeometry';
import { KEYBOARD_SIZE_STEP, MAX_KEYBOARD_SIZE, MIN_KEYBOARD_SIZE, readKeyboardHands, readKeyboardHighlight, readKeyboardSize, saveKeyboardHands, saveKeyboardHighlight, saveKeyboardSize } from '../../components/keyboardSize';
import { keyHeatOf, setKeyboardHeat, useKeyboardHeat, type KeysProgress } from '../../components/keyboardHeat';
import { NO_DRAWN_QUERY, setRealKeys, TOUCH_QUERY, useMedia, useRealKeys } from '../../components/phone';
import { keyboardViewIcons } from './controls';
import type { TypingLanguage } from '@typeguru/contracts';

/** a phone has its own keyboard, so all it asks is whether real keys are connected: with them the choices of a computer are back */
export function KeyboardSettings({ lang, progress }: { lang: TypingLanguage; progress?: KeysProgress }) {
    const { t } = useTranslation();
    const touch = useMedia(TOUCH_QUERY);
    const noDrawn = useMedia(NO_DRAWN_QUERY);
    const realKeys = useRealKeys();
    return (
        <>
            {touch && (noDrawn || realKeys) && (
                <>
                    <label className="check">
                        <input type="checkbox" checked={realKeys} onChange={(e) => setRealKeys(e.target.checked)} data-testid="set-real-keys" />{' '}
                        <i className="pi pi-keyboard" aria-hidden="true" /> {t('settings.realKeys')}
                    </label>
                    <p className="muted small">{t('settings.realKeysHelp')}</p>
                </>
            )}
            {(!noDrawn || realKeys) && <DrawnKeyboardSettings lang={lang} progress={progress} />}
        </>
    );
}

function DrawnKeyboardSettings({ lang, progress }: { lang: TypingLanguage; progress?: KeysProgress }) {
    const { t } = useTranslation();
    const [, refreshKeyboardView] = useState(0);
    const layoutName = (id: string) => t(id === STANDARD_LAYOUT ? `settings.layout_standard_${lang}` : `settings.layout_${id.replace(/-/g, '_')}`);
    const [keyboardSize, setKeyboardSize] = useState(readKeyboardSize);
    const [typedSize, setTypedSize] = useState<string | null>(null);
    const [keyboardHands, setKeyboardHands] = useState(readKeyboardHands);
    const [keyboardHighlight, setKeyboardHighlight] = useState(readKeyboardHighlight);
    const shown = readKeyboardView(lang) !== 'none';
    const view = shownKeyboardView(lang);
    // the choice is offered once there is some progress on this layout
    const heat = progress ? keyHeatOf(progress, lang) : null;
    const heatOn = useKeyboardHeat();
    const staggered = view === 'ansi' || view === 'iso';
    const angleMod = readAngleMod(lang);
    return (
        <div className="settings-keyboard">
            <label className="check settings-keyboard-switch">
                <input
                    type="checkbox"
                    checked={shown}
                    onChange={() => {
                        toggleKeyboardView(lang);
                        refreshKeyboardView((v) => v + 1);
                    }}
                    data-testid="set-keyboard-shown"
                />
                <i className="pi pi-keyboard" aria-hidden="true" /> {t('settings.keyboard')}
            </label>
            {/* switched off, the choices stay in sight, grey and out of reach */}
            <fieldset className="settings-keyboard-body" disabled={!shown} aria-label={t('settings.keyboard')}>
            {keyboardLayouts(lang).length > 1 && (
                <span className="settings-keyboard-row">
                    <select
                        id="set-keyboard-layout"
                        value={readKeyboardLayout(lang)}
                        aria-label={t('settings.keyboardLayout')}
                        title={t('settings.keyboardLayout')}
                        onChange={(e) => {
                            saveKeyboardLayout(e.target.value, lang);
                            refreshKeyboardView((v) => v + 1);
                        }}
                        data-testid="set-keyboard-layout"
                    >
                        <optgroup label={t('settings.layoutGroupDefault')}>
                            <option value={defaultKeyboardLayout(lang)}>{layoutName(defaultKeyboardLayout(lang))}</option>
                        </optgroup>
                        {(['popular', 'more'] as const).map((group) => {
                            const ids = keyboardLayoutGroups(lang)[group];
                            return ids.length === 0 ? null : (
                                <optgroup key={group} label={t(group === 'popular' ? 'settings.layoutGroupPopular' : 'settings.layoutGroupMore')}>
                                    {ids.map((id) => <option key={id} value={id}>{layoutName(id)}</option>)}
                                </optgroup>
                            );
                        })}
                    </select>
                    {staggered && (
                        <span className="segmented key-zones" role="radiogroup" aria-label={t('settings.zones')}>
                            {KEY_ZONES.map((zones) => (
                                <label key={zones} className={readKeyZones() === zones ? 'on' : ''} title={t(zones === 'standard' ? 'settings.zonesStandard' : 'settings.zonesSymmetric')}>
                                    <input
                                        type="radio"
                                        name="set-key-zones"
                                        checked={readKeyZones() === zones}
                                        aria-label={t(zones === 'standard' ? 'settings.zonesStandard' : 'settings.zonesSymmetric')}
                                        onChange={() => {
                                            saveKeyZones(zones);
                                            refreshKeyboardView((v) => v + 1);
                                        }}
                                        data-testid={`set-key-zones-${zones}`}
                                    />
                                    <i className={`pi ${zones === 'standard' ? 'pi-zones-standard' : 'pi-zones-symmetric'}`} aria-hidden="true" />
                                </label>
                            ))}
                        </span>
                    )}
                </span>
            )}
            <span className="settings-keyboard-row">
            <select
                id="set-keyboard-view"
                value={view}
                aria-label={t('settings.keyboard')}
                onChange={(e) => {
                    const view = e.target.value as KeyboardView;
                    saveKeyboardView(view, lang);
                    refreshKeyboardView((v) => v + 1);
                }}
                data-testid="set-keyboard-view"
            >
                {keyboardViews(lang).filter((view) => view !== 'none').map((view) => (
                    <option key={view} value={view}>
                        <i className={`pi keyboard-view-icon ${keyboardViewIcons[view]}`} aria-hidden="true" />
                        {t(`settings.keyboard_${view}`)}
                    </option>
                ))}
            </select>
            {staggered && (
                <span className="segmented key-zones" role="radiogroup" aria-label={t('settings.angle')}>
                    {[false, true].map((on) => (
                        <label key={String(on)} className={angleMod === on ? 'on' : ''} title={t(on ? 'settings.angleOn' : 'settings.angleOff')}>
                            <input
                                type="radio"
                                name="set-angle-mod"
                                checked={angleMod === on}
                                aria-label={t(on ? 'settings.angleOn' : 'settings.angleOff')}
                                onChange={() => {
                                    saveAngleMod(on, lang);
                                    refreshKeyboardView((v) => v + 1);
                                }}
                                data-testid={`set-angle-mod-${on ? 'on' : 'off'}`}
                            />
                            <i className={`pi ${on ? 'pi-angle-mod-on' : 'pi-angle-mod-off'}`} aria-hidden="true" />
                        </label>
                    ))}
                </span>
            )}
            </span>
            <span className="settings-keyboard-row">
            <label className="check settings-keyboard-hands">
                <input
                    type="checkbox"
                    checked={keyboardHands}
                    onChange={(e) => {
                        saveKeyboardHands(e.target.checked);
                        setKeyboardHands(e.target.checked);
                    }}
                    data-testid="set-keyboard-hands"
                />{' '}
                {t('settings.keyboardHands')}
            </label>
            <label className="check settings-keyboard-hands">
                <input
                    type="checkbox"
                    checked={keyboardHighlight}
                    onChange={(e) => {
                        saveKeyboardHighlight(e.target.checked);
                        setKeyboardHighlight(e.target.checked);
                    }}
                    data-testid="set-keyboard-highlight"
                />{' '}
                {t('settings.keyboardHighlight')}
            </label>
            {heat && (
                <label className="check settings-keyboard-hands">
                    <input type="checkbox" checked={heatOn} onChange={(e) => setKeyboardHeat(e.target.checked)} data-testid="set-keyboard-heat" />{' '}
                    {t('settings.keyboardHeat')}
                </label>
            )}
            <label className="check settings-keyboard-hands settings-keyboard-size-field">
                {t('settings.keyboardSizeLabel')}
                <input
                    type="number"
                    className="settings-keyboard-size"
                    min={MIN_KEYBOARD_SIZE}
                    max={MAX_KEYBOARD_SIZE}
                    step={KEYBOARD_SIZE_STEP}
                    value={typedSize ?? keyboardSize}
                    onBlur={() => setTypedSize(null)}
                    aria-label={t('settings.keyboardSize')}
                    title={t('settings.keyboardSize')}
                    onChange={(e) => {
                        // what is being typed stays in the field: "1" of "120" is not a size yet
                        setTypedSize(e.target.value);
                        const value = Math.round(Number(e.target.value) / KEYBOARD_SIZE_STEP) * KEYBOARD_SIZE_STEP;
                        if (value < MIN_KEYBOARD_SIZE || value > MAX_KEYBOARD_SIZE) return;
                        saveKeyboardSize(value);
                        setKeyboardSize(value);
                    }}
                    data-testid="set-keyboard-size"
                />
                <span className="muted">%</span>
            </label>
            </span>
            <div className="settings-keyboard-preview" data-testid="keyboard-preview">
                <TypingKeyboard
                    key={`${lang}-${keyboardSize}`}
                    next={null}
                    hands={false}
                    lang={lang}
                    geometry={view}
                    layout={readKeyboardLayout(lang)}
                    heat={heatOn ? heat : null}
                />
                {/* the room on the right is kept either way, so the keys do not move when the hands are switched */}
                <span className="settings-keyboard-hand">{keyboardHands && <HandSample />}</span>
            </div>
            </fieldset>
        </div>
    );
}
