/** What a press of the build or the destroy key does in TypeWorld, without the page. Which keys they are: hotkeys.ts. */

export type Tool = 'build' | 'destroy';

/**
 * What the key of a tool (B builds, X destroys) does: from the other tool the press only switches; with the tool in hand it acts where the pointer is, when
 * there is something for this tool. `asking`: the first switch to destroying is still being explained, so nothing happens behind the dialog.
 */
export const toolPress = (tool: Tool, now: { mode: string; asking: boolean; target: string | undefined }): 'switch' | 'act' | 'none' =>
    now.asking ? 'none' : now.mode !== tool ? 'switch' : now.target === tool ? 'act' : 'none';
