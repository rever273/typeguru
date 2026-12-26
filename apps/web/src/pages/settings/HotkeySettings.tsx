/** The keyboard shortcuts: a button in the main settings, and the window where every shortcut of the practice and of TypeWorld can be changed. */
import { Fragment, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { NO_DRAWN_QUERY, useMedia, useRealKeys } from '../../components/phone';
import { SettingsDialog } from '../../components/TrainingDialog';
import { comboOf, HOTKEY_SCOPES, hotkeyActions, resetHotkeys, setHotkey, useHotkeys, type HotkeyRefusal, type HotkeyScope } from '../../hotkeys';

/** the icon of an action and its colour (a --tone of the theme) */
const LOOKS: Record<HotkeyScope, Record<string, [icon: string, tone: string]>> = {
    practice: {
        restart: ['pi-refresh', 'blue'],
        newText: ['pi-file-edit', 'green'],
        focus: ['pi-focus', 'purple'],
        keyboard: ['pi-keyboard', 'cyan'],
        pause: ['pi-pause', 'orange'],
    },
    world: {
        rotate: ['pi-turn-block', 'purple'],
        build: ['pi-hammer', 'green'],
        destroy: ['pi-pickaxe', 'red'],
        undo: ['pi-undo', 'gold'],
        practice: ['pi-keyboard', 'blue'],
        cancel: ['pi-times', 'orange'],
        left: ['pi-arrow-left', 'blue'],
        right: ['pi-arrow-right', 'blue'],
        up: ['pi-arrow-up', 'blue'],
        down: ['pi-arrow-down', 'blue'],
    },
};
const toneOf = (tone: string) => ({ '--tone': `var(--tone-${tone})` }) as CSSProperties;

type Row = { scope: HotkeyScope; action: string };

/** "Ctrl+←" as drawn keys */
const Keycaps = ({ name }: { name: string }) =>
    name.split(/\+(?=.)/).map((key, i) => (
        <Fragment key={key}>
            {i > 0 && <span className="hotkey-plus">+</span>}
            <kbd>{key}</kbd>
        </Fragment>
    ));

function HotkeyDialog({ close }: { close: () => void }) {
    const { t } = useTranslation();
    const { name, changed } = useHotkeys();
    /** the row that waits for its new keys, and why the last ones were not taken */
    const [waiting, setWaiting] = useState<(Row & { refused: HotkeyRefusal | null }) | null>(null);
    const nameOf = (scope: HotkeyScope, action: string) => t(`settings.hotkeyNames.${scope}.${action}`);
    const isWaiting = (row: Row) => waiting?.scope === row.scope && waiting.action === row.action;

    const take = (row: Row) => (e: KeyboardEvent) => {
        if (!isWaiting(row)) return;
        // nothing else may react while the keys are being chosen: neither the browser nor the window (Esc closes it)
        e.preventDefault();
        e.stopPropagation();
        const combo = e.repeat ? null : comboOf(e.nativeEvent);
        if (!combo) return;
        const refused = setHotkey(row.scope, row.action, combo);
        // Esc gives up the choice, except for the actions that may have it
        setWaiting(refused && combo !== 'Escape' ? { ...row, refused } : null);
    };
    const reason = (refused: HotkeyRefusal, scope: HotkeyScope) =>
        refused.why === 'taken' ? t('settings.hotkeyTaken', { name: nameOf(scope, refused.by) }) : t(refused.why === 'typing' ? 'settings.hotkeyTyping' : 'settings.hotkeyReserved');

    return (
        <SettingsDialog title={t('settings.hotkeys')} icon="pi-keyboard" close={close}>
            <p className="muted small">{t('settings.hotkeysHelp')}</p>
            {HOTKEY_SCOPES.map((scope) => (
                <section key={scope} className="hotkey-group" style={toneOf(scope === 'practice' ? 'blue' : 'green')} aria-labelledby={`hotkeys-${scope}`}>
                    <h4 id={`hotkeys-${scope}`}>
                        <i className={`pi ${scope === 'practice' ? 'pi-keyboard' : 'pi-globe'}`} aria-hidden="true" />{' '}
                        {t(scope === 'practice' ? 'settings.hotkeysPractice' : 'settings.hotkeysWorld')}
                    </h4>
                    <ul>
                        {hotkeyActions(scope).map((action) => {
                            const row = { scope, action };
                            const on = isWaiting(row);
                            const [icon, tone] = LOOKS[scope][action] ?? ['pi-key', 'blue'];
                            return (
                                <li key={action} style={toneOf(tone)}>
                                    <i className={`pi ${icon} hotkey-icon`} aria-hidden="true" />
                                    <span className="hotkey-name" id={`hotkey-${scope}-${action}`}>{nameOf(scope, action)}</span>
                                    <button
                                        type="button"
                                        className={`btn hotkey-key${on ? ' on' : ''}`}
                                        aria-describedby={`hotkey-${scope}-${action}`}
                                        onClick={(e) => {
                                            e.currentTarget.focus(); // Safari does not focus a clicked button
                                            setWaiting(on ? null : { ...row, refused: null });
                                        }}
                                        onKeyDown={take(row)}
                                        onKeyUp={(e) => {
                                            if (on) e.preventDefault(); // Space must not press the button
                                        }}
                                        onBlur={() => setWaiting((now) => (now?.scope === scope && now.action === action ? null : now))}
                                        data-testid={`hotkey-${scope}-${action}`}
                                    >
                                        {on ? t('settings.hotkeyPress') : <Keycaps name={name(scope, action)} />}
                                    </button>
                                    {on && waiting?.refused && (
                                        <span className="hotkey-refused" role="alert">
                                            {reason(waiting.refused, scope)}
                                        </span>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                </section>
            ))}
            <div className="actions">
                <button type="button" className="btn" onClick={resetHotkeys} disabled={!changed} data-testid="hotkeys-reset">
                    <i className="pi pi-refresh" aria-hidden="true" /> {t('settings.hotkeysReset')}
                </button>
                <button type="button" className="btn btn-primary" onClick={close}>
                    {t('settings.hotkeysDone')}
                </button>
            </div>
        </SettingsDialog>
    );
}

export function HotkeySettings() {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    const realKeys = useRealKeys();
    // a phone has no keys to choose, unless a keyboard is connected to it
    const phone = useMedia(NO_DRAWN_QUERY);
    if (phone && !realKeys) return null;
    return (
        <div className="settings-main-field">
            <span className="settings-label">
                <i className="pi pi-keyboard" aria-hidden="true" /> {t('settings.hotkeys')}
            </span>
            <button type="button" className="btn settings-hotkeys" onClick={() => setOpen(true)} aria-haspopup="dialog" data-testid="settings-hotkeys">
                <i className="pi pi-cog" aria-hidden="true" /> {t('settings.hotkeysEdit')}
            </button>
            <p className="muted small">{t('settings.hotkeysAbout')}</p>
            {open && <HotkeyDialog close={() => setOpen(false)} />}
        </div>
    );
}
