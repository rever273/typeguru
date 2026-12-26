import { createPortal } from 'react-dom';

// Development-only scenario controls, like the worldDebug measurements panel.
export default function GoalPreviewPanel({ reset, idle, finish }: { reset: () => void; idle?: () => void; finish?: () => void }) {
    return createPortal(<div data-goal-preview="" style={{ position: 'fixed', top: 8, left: 8, zIndex: 9999, pointerEvents: 'auto', background: '#fff', display: 'flex', gap: 5, padding: 4, borderRadius: 5 }}>
        <select aria-label="goalPreview" value={new URLSearchParams(location.search).get('goalPreview') ?? ''}
            onChange={e => {
                const url = new URL(location.href);
                url.searchParams.set('goalPreview', e.target.value);
                location.assign(url);
            }}>
            {['welcome-guest', 'welcome-account', 'welcome-idle', 'welcome-earn', 'daily-path', 'daily-last-slot', 'daily-done', 'home-themes', 'home-tight', 'home-pending'].map(id => <option key={id}>{id}</option>)}
        </select>
        {idle && <button type="button" onClick={idle}>+8s</button>}
        {finish && <button type="button" data-testid="preview-finish" style={{color:'white',background:'#22633c',padding:'4px 10px'}} onClick={finish}>&#10003; Finish</button>}
        <button type="button" onClick={reset}>&#8635;</button>
        <button type="button" onClick={e => { e.currentTarget.parentElement!.style.display = 'none'; }}>&#215;</button>
    </div>, document.body);
}
