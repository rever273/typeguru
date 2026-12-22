/** The keys of TypeWorld, without the page: which letter a press means, and what a press of B or X does. */

/** a Latin layout by its own letters (Dvorak has them elsewhere), any other one (Russian, Hindi) by the key's place */
export const worldKey = (e: Pick<KeyboardEvent, 'key' | 'code'>): string =>
    !/^[a-z]$/i.test(e.key) && /^Key[RBX]$/.test(e.code) ? e.code.slice(3).toLowerCase() : e.key.toLowerCase();

export type Tool = 'build' | 'destroy';
/** the tool a key takes, or null; a held key acts once, so its repeats take none */
export const toolOf = (key: string, repeat: boolean): Tool | null => (repeat ? null : key === 'b' ? 'build' : key === 'x' ? 'destroy' : null);

/**
 * What B (build) or X (destroy) does: from the other tool the press only switches; with the tool in hand it acts where the pointer is, when
 * there is something for this tool. `asking`: the first switch to destroying is still being explained, so nothing happens behind the dialog.
 */
export const toolPress = (tool: Tool, now: { mode: string; asking: boolean; target: string | undefined }): 'switch' | 'act' | 'none' =>
    now.asking ? 'none' : now.mode !== tool ? 'switch' : now.target === tool ? 'act' : 'none';
