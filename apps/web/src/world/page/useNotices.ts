import { useCallback, useRef, useState } from 'react';
import type { Notice } from '../worldPageConfig';

/** the message over the map: one at a time, gone by itself after a while */
export function useNotices() {
    const [notice, setNotice] = useState<Notice | null>(null);
    const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const lastNotice = useRef({ text: '', at: 0 });

    const show = useCallback((n: Notice | null) => {
        if (!n) {
            if (noticeTimer.current) clearTimeout(noticeTimer.current);
            setNotice(null);
            return;
        }
        // the same message again within two seconds is not shown twice
        const text = `${n.key}|${JSON.stringify(n.values ?? {})}`;
        const now = Date.now();
        if (lastNotice.current.text === text && now - lastNotice.current.at < 2000) return;
        if (noticeTimer.current) clearTimeout(noticeTimer.current);
        lastNotice.current = { text, at: now };
        setNotice(n);
        noticeTimer.current = setTimeout(() => setNotice(null), n.idea ? 12000 : n.practice || n.login ? 9000 : 4500);
    }, []);
    return { notice, show };
}
