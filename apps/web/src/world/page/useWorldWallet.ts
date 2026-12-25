import { useCallback, useRef, type Dispatch, type SetStateAction } from 'react';
import type { WorldFigures, WorldState, WorldWallet } from '@typeguru/contracts';

export type WorldWallets = ReturnType<typeof useWorldWallet>;

/** the points: the server's newest answer about them, less what the changes on their way will cost */
export function useWorldWallet(setState: Dispatch<SetStateAction<WorldState | null>>) {
    // D152: changes go to the server one after another (a block on a block just placed needs that one stored first); the page shows them at
    // once. `owed`: the prices of builds shown but not yet answered, kept off every wallet the server sends meanwhile
    const owed = useRef(0);
    /** the newest wallet the server sent; the balance shown is it minus `owed` */
    const serverWallet = useRef<WorldWallet | null>(null);
    const showBalance = () => {
        const w = serverWallet.current;
        if (w) setState((s) => (s ? { ...s, wallet: { ...w, balance: Math.max(0, w.balance - owed.current) } } : s));
    };
    // the newest answer wins: wallet and figures from an older request never replace newer ones
    const seq = useRef({ sent: 0, applied: 0 });
    const applyServer = useCallback((stamp: number, wallet: WorldWallet, figures: WorldFigures) => {
        if (stamp < seq.current.applied) return;
        seq.current.applied = stamp;
        serverWallet.current = wallet;
        const balance = Math.max(0, wallet.balance - owed.current);
        setState((s) => (s ? { ...s, wallet: { ...wallet, balance }, figures } : s));
    }, []);
    return { owed, serverWallet, showBalance, seq, applyServer };
}
