import { useTranslation } from 'react-i18next';
import type { Opening } from '../worldPageConfig';

/** the first opening, step by step, with its bar */
export function WorldOpening({ loading }: { loading: Opening }) {
    const { t } = useTranslation();
    return (
        <div className="world-overlay world-loading" role="status" aria-live="polite">
            <span>
                {loading.step === 'connect'
                    ? t('world.loadingSteps.connect')
                    : loading.step === 'map'
                      ? t('world.loadingSteps.map')
                      : t('world.loadingSteps.draw')}
            </span>
            <span className="world-loading-bar" aria-hidden="true">
                <span style={{ width: `${Math.round(loading.share * 100)}%` }} />
            </span>
        </div>
    );
}
