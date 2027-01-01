import { useEffect, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import type { WorldSign } from '@typeguru/contracts';
import { SIGN_TEXT_MAX } from '@typeguru/core';
import { ApiRequestError, fetchWorldSign, saveWorldSign } from '../api';

/**
 * D196: a name board's text. Anybody reads it; the first signed-in account with a confirmed address writes it and then alone changes or
 * erases it (an administrator may erase it). The server checks the text; a refusal is shown as its reason.
 */
export function WorldSignPanel({ id, unsaved, onSaved, onClose }: { id: number; /** told whether a text is written and not saved: a click beside the panel then keeps it */ unsaved: RefObject<boolean>; onSaved: (id: number, text: string | null) => void; onClose: () => void }) {
    const { t } = useTranslation();
    const [sign, setSign] = useState<WorldSign | 'gone' | null>(null);
    const [draft, setDraft] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    useEffect(() => {
        let stale = false;
        setSign(null);
        setError(null);
        fetchWorldSign(id)
            .then((s) => {
                if (stale) return;
                setSign(s);
                setDraft(s.text ?? '');
            })
            .catch((e) => {
                if (stale) return;
                // only a missing board is "gone"; anything else (network, server) is an ordinary error with a retry by reopening
                if (e instanceof ApiRequestError && e.status === 404) setSign('gone');
                else setError(t('world.errors.generic'));
            });
        return () => {
            stale = true;
        };
    }, [id]);

    useEffect(() => {
        unsaved.current = sign !== null && sign !== 'gone' && sign.canWrite && draft.trim() !== (sign.text ?? '');
        return () => {
            unsaved.current = false;
        };
    }, [unsaved, sign, draft]);

    const save = async (text: string) => {
        setBusy(true);
        setError(null);
        try {
            const s = await saveWorldSign(id, text);
            setSign(s);
            setDraft(s.text ?? '');
            onSaved(id, s.text);
        } catch (e) {
            const code = e instanceof ApiRequestError ? e.code : 'generic';
            setError(t(`world.sign.errors.${code}`, { defaultValue: '' }) || t(`world.errors.${code}`, { defaultValue: '' }) || t('world.errors.generic'));
        } finally {
            setBusy(false);
        }
    };

    const length = [...draft].length;
    return (
        <div className="world-guide world-plaque-panel world-sign-panel" role="dialog" aria-label={t('world.sign.title')}>
            <div className="world-guide-head">
                <strong>{t('world.sign.title')}</strong>
                <button type="button" className="btn" onClick={onClose} aria-label={t('world.close')}>
                    <i className="pi pi-times" aria-hidden="true" />
                </button>
            </div>
            {sign === null && !error && <p className="muted">{t('common.loading')}</p>}
            {sign === 'gone' && <p>{t('world.sign.gone')}</p>}
            {sign && sign !== 'gone' && (
                <>
                    {sign.text !== null ? (
                        <>
                            <p className="world-sign-text">{sign.text}</p>
                            {!sign.shared && <p className="muted">{sign.mine ? t('world.sign.byYou') : sign.author ? t('world.sign.by', { name: sign.author }) : t('world.sign.byUnknown')}</p>}
                        </>
                    ) : (
                        <p className="muted">{t('world.sign.empty')}</p>
                    )}
                    {sign.canWrite ? (
                        <form
                            className="world-sign-form"
                            onSubmit={(e) => {
                                e.preventDefault();
                                if (draft.trim() && !busy) void save(draft);
                            }}
                        >
                            <input
                                type="text"
                                value={draft}
                                maxLength={SIGN_TEXT_MAX * 2}
                                onChange={(e) => setDraft(e.target.value)}
                                placeholder={t('world.sign.placeholder')}
                                aria-label={t('world.sign.placeholder')}
                                autoFocus
                            />
                            <span className={`muted world-sign-count${length > SIGN_TEXT_MAX ? ' bad' : ''}`}>
                                {length}/{SIGN_TEXT_MAX}
                            </span>
                            <p className="muted">{sign.text === null ? t('world.sign.firstNote') : t('world.sign.ownNote')}</p>
                            <div className="world-try-actions">
                                <button type="submit" className="btn btn-primary" disabled={busy || !draft.trim() || length > SIGN_TEXT_MAX || draft.trim() === sign.text}>
                                    <i className="pi pi-pencil" aria-hidden="true" /> {t('world.sign.save')}
                                </button>
                                {sign.canErase && (
                                    <button type="button" className="btn" disabled={busy} onClick={() => void save('')}>
                                        <i className="pi pi-trash" aria-hidden="true" /> {t('world.sign.erase')}
                                    </button>
                                )}
                            </div>
                        </form>
                    ) : (
                        <>
                            {sign.reason && sign.reason !== 'SIGN_TAKEN' && <p className="muted">{t(`world.sign.reasons.${sign.reason}`)}</p>}
                            {sign.canErase && (
                                <div className="world-try-actions">
                                    <button type="button" className="btn" disabled={busy} onClick={() => void save('')}>
                                        <i className="pi pi-trash" aria-hidden="true" /> {t('world.sign.erase')}
                                    </button>
                                </div>
                            )}
                        </>
                    )}
                </>
            )}
            {error && (
                <p className="world-sign-error" role="alert">
                    {error}
                </p>
            )}
        </div>
    );
}
