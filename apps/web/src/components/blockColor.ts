import type { CSSProperties } from 'react';

/** a block's own colour for its name (class block-name): the styles move its lightness to what each theme can show */
export const blockColor = (color: string | undefined): CSSProperties | undefined => (color ? ({ '--block-color': color } as CSSProperties) : undefined);
