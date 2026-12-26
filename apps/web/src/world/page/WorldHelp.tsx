import { useEffect, useRef, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { useHotkeys } from '../../hotkeys';
import { HELP_MOUSE, HELP_TOUCH } from '../worldPageConfig';

/** whether the controls list is open */
export function useHelp() {
    const [help, setHelp] = useState(false);
    const helpBox = useRef<HTMLDivElement>(null);
    // the controls list goes away with a press of any other button of the page (its own button closes it by itself)
    useEffect(() => {
        if (!help) return;
        const away = (e: MouseEvent) => {
            const button = e.target instanceof Element ? e.target.closest('button, a, [role="button"]') : null;
            if (button && !button.hasAttribute('data-world-help') && !helpBox.current?.contains(button)) setHelp(false);
        };
        document.addEventListener('click', away, true);
        return () => document.removeEventListener('click', away, true);
    }, [help]);
    return { help, setHelp, helpBox };
}

/** the short controls list: a phone gets only what a finger does */
export function WorldHelp({ touch, box }: { touch: boolean; box: RefObject<HTMLDivElement | null> }) {
    const { t } = useTranslation();
    const { name } = useHotkeys();
    const keys = Object.fromEntries((['rotate', 'build', 'destroy', 'cancel', 'undo', 'practice'] as const).map((action) => [action, name('world', action)]));
    return (
        <div className="world-help" role="note" ref={box}>
            <ul>
                {(touch ? HELP_TOUCH : HELP_MOUSE).map(([k, icon]) => (
                    <li key={k}>
                        <i className={`pi ${icon}`} aria-hidden="true" />
                        <span>{t(`world.helpText.${k}`, keys)}</span>
                    </li>
                ))}
            </ul>
        </div>
    );
}
