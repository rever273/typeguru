import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { WorldPerfReport } from '@typeguru/contracts';
import { sendWorldReport } from '../api';

/**
 * D157: the "Lag report" window. It says what the report holds and sends it only when the person presses Send; the answer is a short
 * code the person can quote when they write about the lag, so the administrator finds the very report.
 */
export function WorldReport({ collect, onClose }: { collect: () => WorldPerfReport | null; onClose: () => void }) {
    const { t } = useTranslation();
    const [state, setState] = useState<{ kind: 'ready' } | { kind: 'sending' } | { kind: 'sent'; code: string } | { kind: 'failed' }>({ kind: 'ready' });

    const send = async () => {
        const report = collect();
        if (!report) return setState({ kind: 'failed' });
        setState({ kind: 'sending' });
        try {
            const { id } = await sendWorldReport(report);
            setState({ kind: 'sent', code: id });
        } catch {
            setState({ kind: 'failed' });
        }
    };

    return (
        <div className="world-admin world-report" role="dialog" aria-label={t('world.report.title')}>
            <div className="world-admin-head">
                <strong>
                    <i className="pi pi-exclamation-triangle" aria-hidden="true" /> {t('world.report.title')}
                </strong>
                <button type="button" className="world-notice-close" onClick={onClose} aria-label={t('world.close')}>
                    ×
                </button>
            </div>
            {state.kind === 'sent' ? (
                <p role="status">{t('world.report.sent', { code: state.code })}</p>
            ) : (
                <>
                    <p>{t('world.report.lead')}</p>
                    <p className="muted">{t('world.report.privacy')}</p>
                    {state.kind === 'failed' && <p className="world-admin-error">{t('world.report.failed')}</p>}
                    <div>
                        <button type="button" className="btn btn-primary" disabled={state.kind === 'sending'} onClick={() => void send()}>
                            <i className="pi pi-send" aria-hidden="true" /> {t('world.report.send')}
                        </button>
                    </div>
                </>
            )}
        </div>
    );
}
