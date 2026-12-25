/** Deleting the account: a button, then the word DELETE typed by hand. */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

export function DeleteAccount({ busy, onDelete }: { busy: boolean; onDelete: () => void }) {
    const { t } = useTranslation();
    const [confirming, setConfirming] = useState(false);
    const [word, setWord] = useState('');
    return (
        <div className="account-delete">
            <p><i className="pi pi-trash" aria-hidden="true" /> {t('settings.deleteTitle')}</p>
            <p className="muted small">{t('settings.deleteHelp')}</p>
            {!confirming ? (
                <p>
                    <button type="button" className="btn" onClick={() => setConfirming(true)} data-testid="delete-open">
                        <i className="pi pi-trash" aria-hidden="true" /> {t('settings.deleteOpen')}
                    </button>
                </p>
            ) : (
                <>
                    <label className="account-delete-label">
                        {t('settings.deleteType')}
                        <input
                            className="ym-disable-keys"
                            type="text"
                            value={word}
                            onChange={(e) => setWord(e.target.value)}
                            autoComplete="off"
                            data-testid="delete-word"
                        />
                    </label>
                    <p>
                        <button
                            type="button"
                            className="btn btn-primary"
                            onClick={() => onDelete()}
                            disabled={busy || word !== 'DELETE'}
                            data-testid="delete-confirm"
                        >
                            <i className="pi pi-trash" aria-hidden="true" /> {t('settings.deleteConfirm')}
                        </button>{' '}
                        <button
                            type="button"
                            className="btn"
                            onClick={() => {
                                setConfirming(false);
                                setWord('');
                            }}
                            disabled={busy}
                        >
                            <i className="pi pi-times" aria-hidden="true" /> {t('common.cancel')}
                        </button>
                    </p>
                </>
            )}
        </div>
    );
}
