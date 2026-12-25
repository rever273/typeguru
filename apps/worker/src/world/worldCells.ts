/** Small things the care of the world counts with: a day, a cell by its key, the four sides of a cell. */
export const DAY = 86_400_000;
export const cellKey = (x: number, y: number, z: number): string => `${x},${y},${z}`;
export const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
