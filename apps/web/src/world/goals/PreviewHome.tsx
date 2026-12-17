import { useState } from 'react';
import GoalPreviewPanel from '../GoalPreviewPanel';
import { HomeSuggestions } from './HomeSuggestionsPanel';
import type { Suggestion } from './homeThemes';

export default function PreviewHome({ find }: { find: (id: Suggestion) => void }) {
    const [version, reset] = useState(0);
    const mode = new URLSearchParams(location.search).get('goalPreview');
    return <>
        <GoalPreviewPanel reset={() => reset(n => n + 1)} />
        <div className="world-guide world-home-panel">
            <HomeSuggestions key={version} identity="preview" preview find={find}
                plot={mode === 'home-pending' ? null : { done: new Set<Suggestion>(['lights']),
                    space: mode === 'home-tight' ? 0 : 12, walls: 12, path: true }} />
        </div>
    </>;
}
