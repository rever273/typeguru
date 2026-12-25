/** a source of chance: a number from 0 up to, not including, 1. Every rule that draws takes it from the caller */
export type Rng = () => number;
